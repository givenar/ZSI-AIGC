/* Read our stored ZIP/ZIP64 export incrementally; never materialize the whole archive. */
(function(root) {
  'use strict';
  function zip64Sizes(extra, packed, unpacked) {
    const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
    for (let offset = 0; offset + 4 <= extra.length;) {
      const tag = view.getUint16(offset, true), length = view.getUint16(offset + 2, true);
      offset += 4;
      if (offset + length > extra.length) throw Error('工程包 ZIP64 字段不完整');
      if (tag === 1) {
        let cursor = offset;
        function integer() {
          if (cursor + 8 > offset + length) throw Error('工程包 ZIP64 大小不完整');
          const value = Number(view.getBigUint64(cursor, true)); cursor += 8;
          if (!Number.isSafeInteger(value)) throw Error('工程包文件大小无效');
          return value;
        }
        if (unpacked === 0xffffffff) unpacked = integer();
        if (packed === 0xffffffff) packed = integer();
        return [packed, unpacked];
      }
      offset += length;
    }
    if (packed === 0xffffffff || unpacked === 0xffffffff) throw Error('工程包缺少 ZIP64 大小');
    return [packed, unpacked];
  }
  async function writeStoredZip(stream, directory, onProgress = () => {}) {
    if (!stream?.getReader) throw Error('浏览器不支持流式保存，请直接下载 ZIP');
    const reader = stream.getReader();
    let chunk = new Uint8Array(), offset = 0, written = 0, bytesWritten = 0;
    const names = new Set();
    async function consume(size, sink) {
      while (size > 0) {
        if (offset === chunk.length) {
          const next = await reader.read();
          if (next.done) throw Error('工程包下载中断，文件不完整');
          chunk = next.value; offset = 0;
          if (!chunk.length) continue;
        }
        const count = Math.min(size, chunk.length - offset, 1024 * 1024);
        await sink(chunk.subarray(offset, offset + count));
        offset += count; size -= count;
      }
    }
    async function read(size) {
      const result = new Uint8Array(size); let cursor = 0;
      await consume(size, part => { result.set(part, cursor); cursor += part.length; });
      return result;
    }
    const crcTable = Uint32Array.from({length:256}, (_, i) => {
      let c = i;
      for (let bit=0; bit<8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    try {
      while (true) {
        const signature = new DataView((await read(4)).buffer).getUint32(0, true);
        if ([0x02014b50, 0x06054b50, 0x06064b50].includes(signature)) break;
        if (signature !== 0x04034b50) throw Error('工程包目录格式不正确');
        const header = new DataView((await read(26)).buffer);
        const flags = header.getUint16(2, true), method = header.getUint16(4, true);
        if (flags & 9 || method !== 0) throw Error('工程包格式不支持直接展开，请下载 ZIP');
        const expectedCrc = header.getUint32(10, true);
        const name = new TextDecoder('utf-8', {fatal:true}).decode(await read(header.getUint16(22, true)));
        const extra = await read(header.getUint16(24, true));
        const [size, unpacked] = zip64Sizes(extra, header.getUint32(14, true), header.getUint32(18, true));
        if (size !== unpacked) throw Error('工程包文件大小不一致');
        const parts = name.split('/');
        if (name.startsWith('/') || parts.some(part => part === '..' || part === '.' || /[\\<>:"|?*\u0000-\u001f]/.test(part))) {
          throw Error('工程包包含不安全路径');
        }
        if (name.endsWith('/')) { await consume(size, () => {}); continue; }
        if (parts.some(part => !part) || names.has(name) || names.size >= 100000) throw Error('工程包路径重复或文件数量无效');
        names.add(name);
        let folder = directory;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, {create:true});
        const handle = await folder.getFileHandle(parts.at(-1), {create:true});
        const writable = await handle.createWritable();
        let crc = 0xffffffff;
        try {
          await consume(size, async part => {
            for (const byte of part) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
            await writable.write(part);
            bytesWritten += part.length;
            onProgress({written, bytesWritten, name});
          });
          if (((crc ^ 0xffffffff) >>> 0) !== expectedCrc) throw Error('工程文件校验失败，请重新下载');
          await writable.close();
        } catch (error) {
          try { await writable.abort(); } catch (_) {}
          throw error;
        }
        written += 1;
        onProgress({written, bytesWritten, name});
      }
      if (!written) throw Error('服务器返回了空工程包');
      return {written, bytesWritten};
    } finally {
      try { await reader.cancel(); } catch (_) {}
      reader.releaseLock();
    }
  }
  function rangedStream(url, size, onRetry = () => {}) {
    if (!Number.isSafeInteger(size) || size <= 0) throw Error('工程包大小无效');
    let offset = 0, cancelled = false, controller;
    return new ReadableStream({
      async pull(sink) {
        if (offset >= size) { sink.close(); return; }
        const end = Math.min(size - 1, offset + 4 * 1024 * 1024 - 1);
        for (let attempt = 0; attempt < 5 && !cancelled; attempt++) {
          controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 120000);
          try {
            const response = await fetch(url, {headers: {Range: `bytes=${offset}-${end}`}, cache:'no-store', signal:controller.signal});
            if ([401,403,404,410].includes(response.status)) throw Object.assign(Error('登录已失效或工程包已过期，请刷新页面'), {terminal:true});
            if ([408,429,500,502,503,504].includes(response.status)) throw Error('下载服务暂时繁忙');
            if (response.status !== 206 || response.headers.get('Content-Range') !== `bytes ${offset}-${end}/${size}`) throw Object.assign(Error('服务器未返回正确的下载分段'), {terminal:true});
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length !== end - offset + 1) throw Error('下载分段不完整');
            if (cancelled) return;
            offset = end + 1; sink.enqueue(bytes); return;
          } catch (error) {
            if (cancelled) return;
            if (error.terminal || attempt === 4) {sink.error(error); return;}
            onRetry({offset, attempt:attempt+1});
            await new Promise(resolve => setTimeout(resolve, Math.min(4000, 500 * 2 ** attempt)));
          } finally {clearTimeout(timeout);}
        }
      },
      cancel() {cancelled = true; controller?.abort();}
    });
  }
  root.MengmanExportStream = {writeStoredZip, zip64Sizes, rangedStream};
  if (typeof module !== 'undefined') module.exports = root.MengmanExportStream;
})(globalThis);
