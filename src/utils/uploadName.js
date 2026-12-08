// multipart/busboy 会把中文文件名按 latin1 解码，这里尝试还原成 UTF-8，避免名称乱码。
function decodeUploadName(name) {
  const raw = String(name || '');
  if (!raw) return raw;
  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\uFFFD') && /[^\x00-\x7F]/.test(decoded)) return decoded;
  } catch (_) {}
  return raw;
}

module.exports = { decodeUploadName };