(function exposeStoryboardHandoff(global) {
  "use strict";

  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  // 「无」/空值不算台词内容，导入视频画布时不写这一行。
  const hasStoryboardText = (value) => {
    const s = String(value ?? '').trim();
    return !!s && !/^(?:无|无。|None|none|N\/A|n\/a|-+|—+)$/iu.test(s);
  };
  const shotHeadingPattern = /^\s*(?:[【\[（(]\s*)?(?:(?:镜号|镜头|分镜)\s*(?:[：:#._-]\s*)?([零〇一二两三四五六七八九十百千\d]{1,8})|第\s*([零〇一二两三四五六七八九十百千\d]{1,8})\s*(?:镜头|分镜|镜))(?:\s*[】\]）)])?(?:\s*[：:._\-|—]\s*)?(.*)\s*$/iu;


  function parseHeadingNumber(value) {
    const text = String(value ?? '').trim();
    if (/^\d+$/u.test(text)) return Number(text);
    if (!/^[零〇一二两三四五六七八九十百千]+$/u.test(text)) return NaN;
    const digits = {'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
    if (!/[十百千]/u.test(text)) return Number([...text].map(c => digits[c]).join(''));
    const units = {'十':10,'百':100,'千':1000};
    let result = 0, digit = 0, previousUnit = Infinity;
    for (const c of text) {
      if (c in digits) { digit = digits[c]; continue; }
      const unit = units[c];
      if (unit >= previousUnit) return NaN;
      result += (digit || 1) * unit;
      digit = 0;
      previousUnit = unit;
    }
    return result + digit;
  }

  function videoDurationLimit(modelId) {
    return seedanceModelId(modelId) === "metaso:seedance2.5-A" ? 30 : 15;
  }

  function seedanceModelId(value) {
    const id = String(value || '').trim();
    if (["metaso:seedance2.0-A", "seedance2.0-A"].includes(id)) return "metaso:seedance2.0-A";
    if (["metaso:seedance2.5-A", "seedance2.5-A"].includes(id)) return "metaso:seedance2.5-A";
    return "";
  }

  function videoModelId(value, fallback = "") {
    const id = String(value?.modelId || value?.model_id || value?.metadata?.model_id || value?.metadata?.modelId || fallback || "");
    return seedanceModelId(id) || id;
  }

  function taskReferenceImageLimit(task, options = {}) {
    const declared = Number(options.maxImages ?? options.referenceImageLimit);
    return Number.isInteger(declared) && declared >= 0 ? declared
      : videoModelId(task, options.modelId || options.model_id) === "tianyue:wan3.0" ? 10 : 9;
  }

  function normalizeVideoResolution(value, modelId = "") {
    const selected = String(value || "").trim().toUpperCase();
    if (["tianyue:wan3.0", "wan3.0"].includes(String(modelId || "").trim().toLowerCase())) return selected || "720P";
    if (seedanceModelId(modelId) && ["1080P_FROM_480P", "1080P_FROM_720P", "2K_FROM_480P", "2K_FROM_720P"].includes(selected)) return selected;
    const resolution = explicitResolution(value) || (seedanceModelId(modelId) ? "720P" : "768P");
    // Keep old 1080P/2K/4K values explicit for the submit gate; only old 768P
    // aliases to the supported 720P tier. Never downgrade unsupported drafts.
    if (seedanceModelId(modelId)) return resolution === "768P" ? "720P" : resolution;
    if (modelId && !["768P", "2K"].includes(resolution)) return "768P";
    return resolution;
  }

  function explicitDuration(value, modelId = "") {
    const text = String(value || "");
    const total = text.match(/(?:总时长|区块时长|整段时长)\s*[：:=]?\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu);
    const perShot = [...text.matchAll(/^\s*(?:时长\s*[：:]\s*|镜头\s*[零〇一二两三四五六七八九十百千\d]+[^\n]*?[，,]\s*)(\d+(?:\.\d+)?)\s*(?:秒|s)/gimu)];
    if (total || perShot.length) {
      const seconds = total ? Number(total[1]) : perShot.reduce((sum, match) => sum + Number(match[1]), 0);
      if (seconds > 0) return clamp(Math.ceil(seconds), 4, videoDurationLimit(modelId));
    }
    const labelled = text.match(/(?:时长|持续(?:时间)?|片长)\s*[：:=]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:秒|s(?:ec(?:onds?)?)?)(?![a-z])/iu);
    const compact = text.match(/(?:^|[\s，,；;|])(?:约\s*)?(\d{1,2}(?:\.\d+)?)\s*(?:秒|s(?:ec(?:onds?)?)?)(?=$|[\s，,；;|）)】])/iu);
    const match = labelled || compact;
    if (!match) return null;
    const number = Number(match[1]);
    return Number.isFinite(number) ? clamp(Math.ceil(number), 4, videoDurationLimit(modelId)) : null;
  }

  function explicitResolution(value) {
    const match = String(value || "").match(/(?:分辨率|清晰度|画质)?\s*[：:=]?\s*(480\s*p|720\s*p|768\s*p|1080\s*p|2\s*k|4\s*k|2160\s*p)(?![\da-z])/iu);
    if (!match) return null;
    const resolution = match[1].replace(/\s/g, "").toUpperCase();
    return resolution === "2160P" ? "2K" : resolution;
  }

  function explicitRatio(value) {
    const match = String(value || "").match(/(?:画幅|比例|宽高比)?\s*[：:=]?\s*(21:9|16:9|9:16|4:3|3:4|1:1)/iu);
    return match ? match[1] : null;
  }

  function normalizeDefaultRatio(value) {
    return explicitRatio(value) || "16:9";
  }

  function normalizeShotNumber(value, fallback) {
    const number = Math.floor(parseHeadingNumber(value));
    return Number.isFinite(number) && number > 0 ? number : fallback;
  }

  function taskTitle(number, headingTail) {
    const base = `视频${String(number).padStart(2, "0")}`;
    const detail = String(headingTail || "")
      .replace(/^(?:时长|景别|机位|运镜|画面|内容)\s*[：:]/u, "")
      .split(/[，,；;|]/u)[0]
      .replace(/\s+/g, " ")
      .trim();
    return detail ? `${base} · ${detail.slice(0, 24)}` : base;
  }

  function makeTask(segment, prelude, index, options) {
    const number = normalizeShotNumber(segment.number, index + 1);
    const ownText = segment.lines.join("\n").trim();
    const prompt = [prelude, ownText].filter(Boolean).join("\n\n").trim();
    const duration = explicitDuration(ownText, options.modelId || options.model_id);
    const resolution = explicitResolution(ownText);
    const ratio = explicitRatio(ownText);
    return {
      shotNumber: number,
      title: taskTitle(number, segment.tail),
      prompt,
      duration: duration || 5,
      durationSource: duration ? "prompt" : "default",
      modelId: String(options.modelId || options.model_id || ""),
      resolution: normalizeVideoResolution(resolution, options.modelId || options.model_id),
      resolutionSource: resolution ? "prompt" : "default",
      ratio: ratio || normalizeDefaultRatio(options.defaultRatio),
      ratioSource: ratio ? "prompt" : "default",
    };
  }

  function structuredPrompt(raw) {
    const characters = Array.isArray(raw.characters) ? raw.characters.join("、") : raw.characters;
    const props = Array.isArray(raw.props) ? raw.props.join("、") : raw.props;
    return [
      raw.block ? `段落：${raw.block}` : "",
      raw.scene ? `场景：${raw.scene}` : "",
      characters ? `角色：${characters}` : "",
      props ? `道具：${props}` : "",
      raw.position ? `分组位置：${raw.position}` : "",
      raw.shot_type ? `景别：${raw.shot_type}` : "",
      raw.action ? `画面与动作：${raw.action}` : "",
      hasStoryboardText(raw.dialogue) ? `对白或旁白：${String(raw.dialogue).trim()}` : "",
    ].filter(Boolean).join("\n");
  }

  function parseStructuredStoryboard(value, options = {}) {
    const text = String(value || "").replace(/^```(?:jsonl|json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
    if (!text) return [];
    let rows;
    try {
      const parsed = JSON.parse(text);
      rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.shots) ? parsed.shots : [parsed]);
    } catch {
      try {
        rows = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).map(line => JSON.parse(line));
      } catch { return []; }
    }
    if (!rows.length || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) return [];
    const looksStructured = rows.some(row => ["block", "scene", "characters", "props", "position", "shot_type", "action", "dialogue"].some(key => key in row));
    if (!looksStructured) return [];
    return rows.map((raw, index) => {
      const durationValue = Number(raw.duration);
      const modelId = videoModelId(raw, options.modelId || options.model_id);
      const duration = Number.isFinite(durationValue) ? clamp(Math.ceil(durationValue), 4, videoDurationLimit(modelId)) : (explicitDuration(raw.duration, modelId) || 5);
      const number = normalizeShotNumber(raw.shot_number ?? raw.shotNumber ?? raw.index, index + 1);
      const details = {
        block: raw.block ?? "",
        scene: raw.scene ?? "",
        characters: raw.characters ?? [],
        props: raw.props ?? [],
        position: raw.position ?? "",
        station_signature: raw.station_signature ?? raw.stationSignature ?? "",
        shot_type: raw.shot_type ?? raw.shotType ?? "",
        action: raw.action ?? "",
        dialogue: raw.dialogue ?? "",
      };
      return {
        shotNumber: number,
        title: String(raw.title || [raw.block, raw.scene, raw.shot_type].filter(Boolean).join(" · ") || `视频${String(number).padStart(2, "0")}`).slice(0, 100),
        prompt: String(raw.prompt || structuredPrompt(details)).trim(),
        duration,
        durationSource: raw.duration !== undefined ? "prompt" : "default",
        modelId,
        resolution: normalizeVideoResolution(raw.resolution, modelId),
        resolutionSource: raw.resolution ? "prompt" : "default",
        ratio: explicitRatio(raw.ratio) || normalizeDefaultRatio(options.defaultRatio),
        ratioSource: raw.ratio ? "prompt" : "default",
        details,
        metadata: { format: "dreamman-storyboard-jsonl-v1", source: raw },
      };
    });
  }

  function parseStoryboardTasks(value, options = {}) {
    const text = String(value || "").replace(/\r\n?/g, "\n").trim();
    if (!text) return [];
    const structured = parseStructuredStoryboard(text, options);
    if (structured.length) return structured;
    const preludeLines = [];
    const segments = [];
    let current = null;

    for (const line of text.split("\n")) {
      const heading = line.match(shotHeadingPattern);
      if (heading) {
        if (current) segments.push(current);
        current = {
          number: parseHeadingNumber(heading[1] || heading[2]),
          tail: String(heading[3] || "").trim(),
          lines: [line.trim()],
        };
      } else if (current) {
        current.lines.push(line);
      } else {
        preludeLines.push(line);
      }
    }
    if (current) segments.push(current);

    if (!segments.length) {
      const duration = explicitDuration(text, options.modelId || options.model_id);
      const resolution = explicitResolution(text);
      const ratio = explicitRatio(text);
      return [{
        shotNumber: 1,
        title: "视频01",
        prompt: text,
        duration: duration || 5,
        durationSource: duration ? "prompt" : "default",
        modelId: String(options.modelId || options.model_id || ""),
        resolution: normalizeVideoResolution(resolution, options.modelId || options.model_id),
        resolutionSource: resolution ? "prompt" : "default",
        ratio: ratio || normalizeDefaultRatio(options.defaultRatio),
        ratioSource: ratio ? "prompt" : "default",
      }];
    }

    const prelude = preludeLines.join("\n").trim();
    const usedNumbers = new Set();
    let nextNumber = 1;
    return segments.map((segment, index) => {
      let number = normalizeShotNumber(segment.number, index + 1);
      if (usedNumbers.has(number)) {
        while (usedNumbers.has(nextNumber)) nextNumber += 1;
        number = nextNumber;
      }
      usedNumbers.add(number);
      nextNumber = Math.max(nextNumber, number + 1);
      return makeTask({ ...segment, number }, prelude, index, options);
    });
  }

  function normalizeAssetCategory(value) {
    const text = String(value || "").toLowerCase();
    if (/(?:character|role|角色|人物|演员)/u.test(text)) return "characters";
    if (/(?:scene|location|场景|地点|环境)/u.test(text)) return "scenes";
    if (/(?:prop|object|道具|物件)/u.test(text)) return "props";
    return "generic";
  }

  function compatibilityStringList(value) {
    const source = Array.isArray(value) ? value : (value === undefined || value === null ? [] : [value]);
    const values = [];
    for (const item of source.flat(Infinity)) {
      const text = String(item || "").trim();
      if (!text) continue;
      const parts = Array.isArray(value) ? [text] : text.split(/[\s,，、;；]+/u);
      for (const part of parts) {
        const normalized = String(part || "").trim();
        if (normalized && !values.includes(normalized)) values.push(normalized);
      }
    }
    return values;
  }

  function normalizeCompatibilityName(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[\s，,。；;：:、|｜/\\【】()[\]{}<>《》“”"'·—_-]+/gu, "")
      .replace(/(?:设定图?|参考图?|资产|素材)$/u, "");
  }

  function shotCompatibilityRelation(shot) {
    const metadata = shot?.metadata && typeof shot.metadata === "object" ? shot.metadata : {};
    const hasImageIds = [metadata, shot].some(value => value && typeof value === "object" && (
      Object.prototype.hasOwnProperty.call(value, "imageIds")
      || Object.prototype.hasOwnProperty.call(value, "image_ids")
    ));
    const imageIds = compatibilityStringList(
      metadata.imageIds ?? metadata.image_ids ?? shot?.imageIds ?? shot?.image_ids,
    );
    const excludedAssetNames = compatibilityStringList(
      metadata.excludedAssetNames
      ?? metadata.excluded_asset_names
      ?? shot?.excludedAssetNames
      ?? shot?.excluded_asset_names,
    );
    return { hasImageIds, imageIds, excludedAssetNames };
  }

  function normalizeReferenceAsset(value, index = 0) {
    if (!value || typeof value !== "object") return null;
    const mime = String(value.mimeType || value.mime_type || value.mediaType || value.media_type || "image").toLowerCase();
    if (mime && !mime.includes("image") && !value.referenceId && !value.reference_id) return null;
    const url = String(value.url || value.result_url || "").trim();
    const referenceId = String(value.referenceId || value.reference_id || "").trim();
    const assetId = String(value.assetId || value.asset_id || "").trim();
    const providerFileId = String(value.providerFileId || value.provider_file_id || "").trim();
    if (!url && !referenceId && !assetId && !providerFileId) return null;
    const name = String(value.name || value.title || `参考图片${index + 1}`).trim().slice(0, 80);
    const sourceText = [
      value.sourceKind, value.source_kind, value.assetKind, value.asset_kind,
      value.category, value.tags, value.description, value.kind, value.role, value.sourceText,
    ].filter(Boolean).join(" ");
    // 资产分类只看显式的类型字段（sourceKind/category 等），不能让 description/image_prompt
    // 参与判断：场景提示词里常出现“无人物/人物动作”等字样，混进 sourceText 会把场景
    // 误判成 characters，导致场景资产在自动绑定时被当成人物、与 sceneNames 永不匹配，
    // 画布上就只剩站位图+部分人物、场景和道具全丢。没有显式类型时才回退到文本推断。
    const explicitKind = [
      value.sourceKind, value.source_kind, value.assetKind, value.asset_kind, value.category,
    ].filter(Boolean).join(" ");
    const explicitCategory = normalizeAssetCategory(explicitKind);
    const isPositioning = Boolean(value.isPositioning || value.is_positioning || /(?:站位|位置图|position(?:ing)?|layout\s*map|构图参考)/iu.test(`${name} ${sourceText}`));
    const category = isPositioning ? "scenes" : (explicitCategory !== "generic" ? explicitCategory : normalizeAssetCategory(sourceText));
    const aliases = compatibilityStringList(
      value.aliases ?? value.entityNames ?? value.entity_names ?? value.bindNames ?? value.bind_names,
    );
    const stationSignature = String(value.stationSignature || value.station_signature || "").trim().slice(0, 240);
    return {
      kind: "image",
      name,
      category,
      description: String(value.description || value.summary || value.prompt || "").trim().slice(0, 2000),
      referenceId,
      assetId,
      provider: String(value.provider || ""),
      providerFileId,
      url,
      sourceText,
      aliases,
      stationSignature,
      sourceShotIds: compatibilityStringList(value.sourceShotIds || value.source_shot_ids),
      episodes: compatibilityStringList(value.episodes),
      refSceneName: String(value.refSceneName || value.ref_scene_name || "").trim(),
      refSceneNames: compatibilityStringList(value.refSceneNames || value.ref_scene_names),
      refCharacters: compatibilityStringList(value.refCharacters || value.ref_characters),
      refProps: compatibilityStringList(value.refProps || value.ref_props),
      isPositioning,
      isLead: Boolean(value.isLead || value.is_lead || value.lead || /(?:主角|男主|女主|protagonist|\blead\b)/iu.test(`${name} ${sourceText}`)),
    };
  }

  function assetIdentity(asset) {
    return asset.referenceId || asset.assetId || asset.providerFileId || asset.url || `${asset.category}:${asset.name}`;
  }

  function mediaRefRole(category) {
    return ({ characters: "character", scenes: "scene", props: "prop" })[category] || "reference";
  }

  function normalizeReferenceAssets(values) {
    const unique = [];
    const identities = new Set();
    for (const [index, raw] of (Array.isArray(values) ? values : []).entries()) {
      const asset = normalizeReferenceAsset(raw, index);
      if (!asset) continue;
      const keys = [asset.referenceId, asset.assetId, asset.providerFileId, asset.url]
        .filter(Boolean)
        .map(value => String(value));
      if (keys.some(key => identities.has(key))) continue;
      (keys.length ? keys : [assetIdentity(asset)]).forEach(key => identities.add(key));
      unique.push(asset);
    }
    return unique;
  }

  function normalizeVoiceAsset(value, index = 0) {
    if (!value || typeof value !== "object") return null;
    const url = String(
      value.audioUrl || value.audio_url || value.previewUrl || value.preview_url
      || value.url || value.sourceUrl || value.source_url || "",
    ).trim();
    const voiceId = String(value.voiceId || value.voice_id || value.id || "").trim();
    const providerFileId = String(value.providerFileId || value.provider_file_id || "").trim();
    if (!url && !providerFileId) return null;
    const metadata = value.metadata && typeof value.metadata === "object" ? value.metadata : {};
    const characterName = String(
      value.characterName || value.character_name || metadata.characterName
      || metadata.character_name || "",
    ).trim().slice(0, 100);
    const characterId = String(
      value.characterId || value.character_id || value.character_asset_id
      || metadata.characterId || metadata.character_id || metadata.character_asset_id || "",
    ).trim().slice(0, 160);
    const aliases = compatibilityStringList(value.aliases ?? metadata.aliases);
    return {
      kind: "audio",
      voiceId,
      name: String(value.name || value.voiceName || value.voice_name || `项目音色${index + 1}`).trim().slice(0, 100),
      characterName,
      characterId,
      aliases,
      provider: String(value.provider || metadata.provider || ""),
      providerFileId,
      url,
      audioUrl: url,
      description: String(value.description || metadata.description || "").trim().slice(0, 1000),
    };
  }

  function normalizeVoiceAssets(values) {
    const unique = [];
    const identities = new Set();
    for (const [index, raw] of (Array.isArray(values) ? values : []).entries()) {
      const voice = normalizeVoiceAsset(raw, index);
      if (!voice) continue;
      const identity = voice.voiceId || voice.providerFileId || voice.url;
      if (!identity || identities.has(identity)) continue;
      identities.add(identity);
      unique.push(voice);
    }
    return unique;
  }

  function searchableTerms(asset) {
    const terms = [asset.name];
    const source = `${asset.name}\n${asset.description}`;
    for (const part of source.split(/[\s，,。；;：:、|｜/\\【】()[\]{}<>《》“”"'·—_-]+/u)) {
      const term = part.trim().replace(/^(?:角色|人物|场景|地点|道具|资产|名称|描述)$/u, "");
      if (term.length >= 2 && term.length <= 24) terms.push(term);
    }
    return [...new Set(terms.filter(Boolean))];
  }

  function assetIdentityKeys(asset) {
    return [asset?.referenceId, asset?.assetId, asset?.providerFileId, asset?.url]
      .map(value => String(value || "").trim())
      .filter(Boolean);
  }

  function taskEntityValues(task, key) {
    const value = task?.details && typeof task.details === "object" ? task.details[key] : undefined;
    if (Array.isArray(value)) return value.map(item => String(item || "").trim()).filter(Boolean);
    // Spaces belong to scene names and English character names, not entities.
    return String(value || "").split(/[,，、;；\n]+/u).map(item => item.trim()).filter(Boolean);
  }

  function taskSpeakingCharacterNames(task) {
    const dialogue = String(task?.details?.dialogue || task?.dialogue || task?.prompt || "")
      .replace(/^\s*(?:对白或旁白|对白|台词|配音)\s*[：:]\s*/gmu, "");
    const names = [];
    const declaredNames = new Set(taskEntityValues(task, "characters").map(normalizeCompatibilityName));
    // The voice/performance note is not part of the speaker's name. Bounding
    // both together made a detailed voice note hide an otherwise known person.
    // Earlier parenthesized age/variant labels belong to the identity; strip
    // only the final note unless the full label is a declared character name.
    for (const match of dialogue.matchAll(/(?:^|[\n。！？!?])\s*((?:[^\n：:（）()]|[（(][^（）()\n]{0,2000}[）)]){1,2100})\s*[：:]/gu)) {
      const label = String(match[1] || "")
        .replace(/^(?:对白或旁白|对白|台词|旁白)\s*/u, "")
        .replace(/\s*(?:OS|OV)\s*$/iu, "")
        .trim();
      const name = (declaredNames.has(normalizeCompatibilityName(label)) ? label : label
        .replace(/\s*[（(][^（）()\n]*[）)]\s*$/u, "")
        .replace(/\s*(?:OS|OV)\s*$/iu, "")
        .trim());
      if (
        name
        && name.length <= 100
        && !/^(?:旁白|画外音|音效|环境音|动作|系统)$/u.test(name)
        && !names.includes(name)
      ) names.push(name);
    }
    return names;
  }

  function voiceCharacterKeys(voice) {
    return [voice?.characterName, ...(Array.isArray(voice?.aliases) ? voice.aliases : [])]
      .map(normalizeCompatibilityName)
      .filter(Boolean);
  }

  function taskSpeakerCharacterId(task, speaker) {
    const normalizedSpeaker = normalizeCompatibilityName(speaker);
    const identities = new Set();
    for (const source of [task?.details, task?.metadata]) {
      if (!source || typeof source !== "object") continue;
      for (const bindings of [source.characterIds, source.character_ids]) {
        if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) continue;
        for (const [name, id] of Object.entries(bindings)) {
          if (normalizeCompatibilityName(name) === normalizedSpeaker && typeof id === "string" && id.trim()) {
            identities.add(id.trim());
          }
        }
      }
    }
    if (identities.size > 1) throw new Error(`人物音色身份关联不唯一：${speaker}，请核对人物关联后重试。`);
    return [...identities][0] || "";
  }

  function selectTaskVoiceRefs(tasks, values) {
    const voices = normalizeVoiceAssets(values);
    return (Array.isArray(tasks) ? tasks : []).map(task => {
      const selected = [];
      const used = new Set();
      for (const speaker of taskSpeakingCharacterNames(task)) {
        const normalizedSpeaker = normalizeCompatibilityName(speaker);
        if (!normalizedSpeaker) continue;
        const characterId = taskSpeakerCharacterId(task, speaker);
        // Identity wins when provided. Name matching is a compatibility path
        // for existing project voices without an explicit character binding.
        const eligible = voices.filter(candidate => (
          !characterId || !candidate.characterId || candidate.characterId === characterId
        ));
        const exactIds = characterId ? eligible.filter(candidate => candidate.characterId === characterId) : [];
        const exactNames = eligible.filter(candidate => normalizeCompatibilityName(candidate.characterName) === normalizedSpeaker);
        const aliases = eligible.filter(candidate => voiceCharacterKeys(candidate).some(key => key === normalizedSpeaker));
        const matches = exactIds.length ? exactIds : (exactNames.length ? exactNames : aliases);
        if (matches.length > 1) {
          throw new Error(`人物音色关联不唯一：${speaker}，请核对当前项目音色名称和别名后重试。`);
        }
        const voice = matches[0];
        if (!voice) continue;
        const identity = voice.voiceId || voice.providerFileId || voice.url;
        if (used.has(identity)) continue;
        used.add(identity);
        selected.push({
          ...voice,
          kind: "audio",
          role: "character_voice",
          characterName: speaker,
          confirmed: true,
          voiceAuto: true,
          primary: false,
          order: selected.length,
        });
      }
      return selected;
    });
  }

  function mergeTaskReferenceMedia(imageRefs, voiceRefs, maxReferences = 9, options = {}) {
    const limit = Math.max(0, Number(maxReferences) || 0);
    const finish = refs => {
      const modelId = videoModelId(null, options.modelId || options.model_id);
      const images = refs.filter(item => item.kind === "image").length;
      const audios = refs.filter(item => item.kind === "audio").length;
      const fallbackIssue = modelId === "tianyue:wan3.0"
        ? images > 10 ? "Wan 3.0 最多使用 10 张参考图片" : audios > 5 ? "Wan 3.0 最多使用 5 条参考音频" : ""
        : seedanceModelId(modelId) ? images > 9 ? "Seedance 最多使用 9 张参考图片" : ""
        : images + audios > Math.min(9, limit) ? `H3 的参考图片与参考音色合计最多 ${Math.min(9, limit)} 个` : "";
      const issue = typeof global.videoReferenceLimitIssue === "function"
        ? global.videoReferenceLimitIssue(refs, modelId, {requireImage:false}) : fallbackIssue;
      if (issue && options.allowReferenceSelectionReview !== true) throw new Error(issue);
      // Import keeps every candidate. The current model's submit gate enforces
      // its actual image/audio budgets before any provider request or billing.
      return refs.map((item, index) => ({ ...item, fileAlias: `文件${index + 1}`, order: index }));
    };
    if (Array.isArray(imageRefs) && imageRefs.length
        && imageRefs.every(item => item.canonicalOrderConfirmed)) {
      const images = normalizeReferenceAssets(imageRefs).map((item, index) => ({
        ...item, kind: "image", confirmed: true, canonicalOrderConfirmed: true,
        primary: Boolean(imageRefs[index].primary),
      }));
      if (images.length !== imageRefs.length) {
        throw new Error("该镜头已确认的参考素材存在无效或重复记录，请核对后再导入");
      }
      const voices = normalizeVoiceAssets(voiceRefs).map((item, index) => ({
        ...item, kind: "audio", role: "character_voice", confirmed: true, primary: false,
        characterName: String(voiceRefs?.[index]?.characterName || item.characterName || ""),
        voiceAuto: Boolean(voiceRefs?.[index]?.voiceAuto),
      }));
      const confirmed = [...images, ...voices];
      return finish(confirmed);
    }
    const images = normalizeReferenceAssets(imageRefs).map((item, index) => ({
      ...item,
      kind: "image",
      order: Number.isFinite(Number(imageRefs?.[index]?.order)) ? Number(imageRefs[index].order) : index,
      primary: Boolean(imageRefs?.[index]?.primary),
      confirmed: Boolean(imageRefs?.[index]?.confirmed),
    })).sort((left, right) => (
      Number(right.isPositioning) - Number(left.isPositioning)
      || Number(right.primary) - Number(left.primary)
      || Number(right.confirmed) - Number(left.confirmed)
      || left.order - right.order
    ));
    const voices = normalizeVoiceAssets(voiceRefs).map((item, index) => ({
      ...item,
      kind: "audio",
      role: "character_voice",
      characterName: String(voiceRefs?.[index]?.characterName || item.characterName || ""),
      confirmed: true,
      voiceAuto: Boolean(voiceRefs?.[index]?.voiceAuto),
      primary: false,
      order: index,
    }));
    // Preserve positioning and existing voice order without discarding an
    // image to make room for audio. Model budgets are checked together above.
    const positioning = images.filter(item => item.isPositioning);
    const remainingImages = images.filter(item => !item.isPositioning);
    return finish([...positioning, ...voices, ...remainingImages]);
  }

  function stripIdentityDirection(value) {
    let inShotSection = false;
    return String(value || "").replace(/【人物身份锁定】[^\r\n]*?说话人与画面人物须对应。[ \t]*(?:\r?\n){0,2}/gu, "")
      .replace(/^\s*【人物身份锁定】[^\r\n]*$/gmu, "")
      .split(/\r?\n/u)
      .filter(line => {
        if (shotHeadingPattern.test(line) || /^\s*【Shot\s*\d+】/iu.test(line)) inShotSection = true;
        else if (/^\s*(?:【|\[)(?:当前场景|场景名称|场景\s*[零〇一二两三四五六七八九十百千\d]*|前置提示词|继承提示词|全局设置|音色约束)(?:\s*[:：][^】\]]*)?(?:】|\])\s*$/u.test(line) || /^\s*(?:当前场景|场景名称|前置提示词|继承提示词|全局设置|音色约束)\s*[:：]/u.test(line)) inShotSection = false;
        // Numbered shots own their timing; only inherited/global duration hints are removed.
        return inShotSection || !/^\s*(?:时长|镜头时长)\s*[:：]\s*\d+(?:\.\d+)?\s*(?:秒|s|seconds?)[。.]?\s*$/iu.test(line);
      })
      .filter(line => !/^\s*仿真人风格(?:[，,]\s*真实人物与实拍电影质感)?[。.]?\s*$/u.test(line))
      .map(line => /^\s*参考素材[：:]/u.test(line)
        ? line.replace(/(@文件\d+)(?=\s*[（(])/gu, '$1是').replace('仅使用以上当前镜头素材，保持角色、场景、服装与关键道具一致。', '')
        : line)
      .join('\n');
  }

  function stripManagedPromptSections(value) {
    const managed = /^(?:参考素材：|音色约束：|【本镜头唯一台词】|【精确台词约束】)/u;
    return String(value || "")
      .replace(/\r\n?/gu, "\n")
      .split(/\n{2,}/u)
      .map(block => block.trim())
      .filter(block => block && !managed.test(block))
      .join("\n\n")
      .trim();
  }

  function exactTaskDialogue(task) {
    const value = String(task?.details?.dialogue || task?.dialogue || "")
      .replace(/\r\n?/gu, "\n")
      .trim();
    return value.slice(0, 1600);
  }

  function refKindLabel(item) {
    const raw = String(item?.sourceKind || item?.category || item?.type || "").trim();
    if (/人物|角色|characters?/iu.test(raw)) return "人物";
    if (/场景|地点|scenes?/iu.test(raw)) return "场景";
    if (/道具|props?/iu.test(raw)) return "道具";
    if (/站位|position|站姿/iu.test(raw)) return "人物站位";
    if (item?.isPositioning) return "人物站位";
    // category 归一化为 characters/scenes/props/generic
    if (/^characters?$/iu.test(raw)) return "人物";
    if (/^scenes?$/iu.test(raw)) return "场景";
    if (/^props?$/iu.test(raw)) return "道具";
    return "";
  }

  function composeTaskPrompt(task, mediaRefs = []) {
    const refs = Array.isArray(mediaRefs) ? mediaRefs : [];
    const imageRefs = refs.filter(item => item.kind === "image");
    const voiceRefs = refs.filter(item => item.kind === "audio");
    const mentionLine = refs.length
      ? `参考素材：${refs.map(item => {
          if (item.kind === "audio") return `@${item.fileAlias}是（${item.characterName || "角色"}音色：${item.name}）`;
          const kind = refKindLabel(item);
          return `@${item.fileAlias}是${kind ? `${kind}` : ""}（${item.name}）`;
        }).join("，")}。${imageRefs.length ? "仅使用以上当前镜头素材，保持角色、场景、服装与关键道具一致。" : ""}`
      : (() => {
          // 没有可用资产图时，也要在前缀注明本镜头涉及的人物/场景/道具，
          // 保证提示词与分镜描述一致、引用关系明确。
          const scene = taskEntityValues(task, "scene").join("、");
          const characters = taskEntityValues(task, "characters").join("、");
          const props = taskEntityValues(task, "props").join("、");
          const parts = [];
          if (characters) parts.push(`人物：${characters}`);
          if (scene) parts.push(`场景：${scene}`);
          if (props) parts.push(`道具：${props}`);
          return parts.length ? `本镜头涉及素材：${parts.join("；")}。` : "";
        })();
    const voiceDirection = voiceRefs.length
      ? `音色约束：${voiceRefs.map(item => `${item.characterName || "角色"}使用@${item.fileAlias}`).join("；")}。只参考当前镜头的说话人和情绪，不得引用其他镜头的台词；不生成背景音乐，保留必要环境声与动作拟音。`
      : "";
    // Keep the @文件N mapping at the very beginning of every video card.
    // The provider sees the reference contract before the shot description,
    // and the user can verify the selected assets without scrolling down.
    // Dialogue already belongs to the structured shot prompt. Do not append a
    // second dialogue block: video providers interpret every word literally.
    return [mentionLine, stripIdentityDirection(stripManagedPromptSections(task?.prompt)), voiceDirection]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 7000);
  }

  function taskCompatibilityContext(task) {
    const sceneNames = taskEntityValues(task, "scene");
    const positionNames = [
      ...taskEntityValues(task, "position"),
      ...taskEntityValues(task, "legacy_position"),
      ...taskEntityValues(task, "positions"),
    ];
    const characterNames = taskEntityValues(task, "characters");
    const propNames = taskEntityValues(task, "props");
    const speakingNames = taskSpeakingCharacterNames(task);
    const stationSignature = String(
      task?.details?.station_signature || task?.details?.stationSignature
      || task?.metadata?.station_signature || task?.metadata?.stationSignature || "",
    ).trim();
    const text = [
      task?.title,
      stripIdentityDirection(stripManagedPromptSections(task?.prompt)),
      task?.details?.scene,
      task?.details?.position,
      ...characterNames,
      ...propNames,
      task?.details?.dialogue,
      task?.details?.action,
    ].filter(Boolean).join("\n");
    const source = task?.metadata?.source && typeof task.metadata.source === "object"
      ? task.metadata.source : {};
    const sourceShotIds = compatibilityStringList(task?.details?.source_shot_ids || source.id);
    const episode = String(task?.details?.episode || task?.metadata?.source_episode || source.episode || '');
    return { text, sceneNames, positionNames, characterNames, propNames, speakingNames, stationSignature, sourceShotIds, episode };
  }

  function episodeNumberList(value) {
    const numbers = [];
    for (const item of compatibilityStringList(value)) {
      const match = /(\d+)/u.exec(String(item));
      if (!match) continue;
      const number = Number(match[1]);
      if (Number.isFinite(number) && !numbers.includes(number)) numbers.push(number);
    }
    return numbers;
  }

  function episodeMatchesTask(asset, context) {
    const assetEpisodes = episodeNumberList(asset?.episodes);
    if (!assetEpisodes.length) return true;
    const taskEpisodes = episodeNumberList(context?.episode);
    return !taskEpisodes.length || assetEpisodes.some(episode => taskEpisodes.includes(episode));
  }

  function positioningMatchesTask(asset, context) {
    if (!asset?.isPositioning) return false;
    if (asset.stationSignature.startsWith('station-shot-v2:') || asset.stationSignature.startsWith('station-group-v3:')) {
      return episodeMatchesTask(asset, context)
        && asset.sourceShotIds.some(id => context.sourceShotIds.includes(id));
    }
    if (!asset.stationSignature && asset.sourceShotIds.length) {
      return episodeMatchesTask(asset, context)
        && asset.sourceShotIds.some(id => context.sourceShotIds.includes(id));
    }
    if (asset.stationSignature && context.stationSignature) {
      return asset.stationSignature === context.stationSignature && episodeMatchesTask(asset, context);
    }
    // 站位资产记录了所属场次（ref_scene_name）时，按本镜头场次名匹配；
    // 「第1集」与数字 episode=1 先归一化，避免跨集串位。
    const sceneNames = [asset.refSceneName, ...(Array.isArray(asset.refSceneNames) ? asset.refSceneNames : [])].filter(Boolean);
    if (sceneNames.length && context.sceneNames.length && episodeMatchesTask(asset, context)) {
      if (sceneNameMatches({ name: sceneNames[0], aliases: sceneNames.slice(1) }, context.sceneNames)) return true;
    }
    if (context.stationSignature) return asset.stationSignature === context.stationSignature;
    // 没有签名时按「第X集-站位N」精确名匹配（合并卡与旧数据），名称本身含集数，不会跨集串位。
    return entityNameMatches(asset, context.positionNames);
  }

  function selectedTaskPositioning(task, values, manual = []) {
    const context = taskCompatibilityContext(task);
    const matching = values.filter(asset => positioningMatchesTask(asset, context));
    const positions = [...new Set(taskEntityValues(task, "positions"))];
    if (positions.length <= 1) {
      const first = matching[0] || manual.find(asset => asset.isPositioning && !asset.stationSignature);
      return first ? [first] : [];
    }
    // Merged cards declare each station in story order. Keep all matching
    // stations; one station cannot describe the rest of the card's microshots.
    const rank = asset => {
      const named = positions.findIndex(name => entityNameMatches(asset, [name]));
      if (named >= 0) return named;
      const source = context.sourceShotIds.findIndex(id => asset.sourceShotIds.includes(id));
      return positions.length + (source >= 0 ? source : context.sourceShotIds.length);
    };
    return matching.sort((left, right) => rank(left) - rank(right));
  }

  function entityNameMatches(asset, names) {
    const assetNames = [asset?.name, ...(Array.isArray(asset?.aliases) ? asset.aliases : [])]
      .map(normalizeCompatibilityName)
      .filter(Boolean);
    if (!assetNames.length) return false;
    return names.some(value => {
      const name = normalizeCompatibilityName(value);
      return Boolean(name && assetNames.some(assetName => (
        name === assetName
      )));
    });
  }

  // 分镜场景名常带「内/外/日/夜」后缀（如「青云宗·祭天台 外 日」），而资产名
  // 通常只有场景本体（「青云宗·祭天台」）。去掉这些后缀后再比对，避免场景资产
  // 因一个「外 日」就匹配不上、导致镜头完全没有场景参考图。
  function sceneCanonicalName(value) {
    return normalizeCompatibilityName(value)
      .replace(/(?:室内景|室外景|内景|外景|室内|室外|清晨|黄昏|白天|夜晚|日景|夜景)+$/u, "")
      .replace(/[内外日夜晨昏]+$/u, "");
  }
  function sceneNameMatches(asset, names) {
    const assetNames = [asset?.name, ...(Array.isArray(asset?.aliases) ? asset.aliases : [])]
      .map(sceneCanonicalName).filter(Boolean);
    if (!assetNames.length) return false;
    return names.some(value => {
      const name = sceneCanonicalName(value);
      if (!name) return false;
      return assetNames.some(assetName => {
        if (assetName === name) return true;
        const short = assetName.length <= name.length ? assetName : name;
        const long = assetName.length <= name.length ? name : assetName;
        // 只有较短名足够具体（≥3 字）时才允许包含匹配，避免「祭坛」误配「祭天台」以外的相似场景。
        return short.length >= 3 && long.includes(short);
      });
    });
  }
  // 场景资产按「精确优先、其次取最具体的一张」选择，避免「山门石阶」和「山门外」
  // 这种相近场景同时被挂上，导致镜头引用到错误场景。
  function selectSceneAssets(available, sceneNames) {
    const scenes = (available || []).filter(asset => asset.category === "scenes" && !asset.isPositioning);
    const picked = [];
    const identities = new Set();
    const canonicalOf = asset => [
      asset?.name, ...(Array.isArray(asset?.aliases) ? asset.aliases : []),
    ].map(sceneCanonicalName).filter(Boolean);
    for (const value of sceneNames || []) {
      const target = sceneCanonicalName(value);
      if (!target) continue;
      let matches = scenes.filter(asset => canonicalOf(asset).includes(target));
      if (!matches.length) {
        const contained = scenes.filter(asset => canonicalOf(asset)
          .some(name => name && (name.includes(target) || target.includes(name))));
        // 取最具体（名字最长）的一张，避免模糊配到更宽泛的场景。
        contained.sort((left, right) => canonicalOf(right).join("").length - canonicalOf(left).join("").length);
        matches = contained.slice(0, 1);
      }
      matches.forEach(asset => {
        const identity = assetIdentity(asset);
        if (!identity || identities.has(identity)) return;
        identities.add(identity);
        picked.push(asset);
      });
    }
    return picked;
  }

  function referenceScore(task, asset) {
    const prompt = String(task.prompt || "");
    let score = 0;
    if (asset.name.length >= 2 && prompt.includes(asset.name)) score += 120 + Math.min(asset.name.length, 20);
    for (const term of searchableTerms(asset)) {
      if (term !== asset.name && prompt.includes(term)) score += 8 + Math.min(term.length, 10);
    }
    if (asset.category === "characters" && /(?:人物|角色|演员|对白|台词|表情|动作)/u.test(prompt)) score += 4;
    if (asset.category === "scenes" && /(?:场景|地点|室内|室外|街|城|房|山|海|夜|昼|环境)/u.test(prompt)) score += 4;
    if (asset.category === "props" && /(?:道具|手持|拿起|桌上|物件)/u.test(prompt)) score += 3;
    return score;
  }

  function automaticTaskAssets(task, values, excludedAssetNames = []) {
    const assets = normalizeReferenceAssets(values);
    const context = taskCompatibilityContext(task);
    const excluded = new Set(excludedAssetNames.map(normalizeCompatibilityName).filter(Boolean));
    const available = assets.filter(asset => !excluded.has(normalizeCompatibilityName(asset.name)));
    const normalizedContext = normalizeCompatibilityName(context.text);
    const explicitlyMentioned = asset => {
      const name = normalizeCompatibilityName(asset?.name);
      return Boolean(name && name.length >= 2 && normalizedContext.includes(name));
    };
    const relevant = asset => {
      if (asset.isPositioning) return positioningMatchesTask(asset, context);
      // Structured shot entities take precedence over narrative substrings.
      // In particular, 居民 must not match 居民丙, nor 活动室 a composite scene.
      const field = ({ characters: "characters", scenes: "scene", props: "props" })[asset.category];
      const names = ({ characters: context.characterNames, scenes: context.sceneNames, props: context.propNames })[asset.category];
      if (field && Object.prototype.hasOwnProperty.call(task?.details || {}, field)) {
        return entityNameMatches(asset, names);
      }
      // Legacy unstructured shots retain their explicit-text fallback.
      if (asset.category === "characters" && entityNameMatches(asset, context.speakingNames)) return true;
      return explicitlyMentioned(asset);
    };
    const picked = [];
    const identities = new Set();
    const append = asset => {
      const identity = assetIdentity(asset);
      if (!identity || identities.has(identity)) return;
      identities.add(identity);
      picked.push(asset);
    };

    // Only explicit shot relations are eligible.  A project-level asset pool is
    // never a reason to bind an image to a shot: if a structured entity name or
    // the complete asset name is absent, the correct automatic result is empty.
    // Users can still add any project asset explicitly in the confirmation UI.
    available
      .filter(asset => asset.isPositioning && relevant(asset))
      .forEach(append);
    if (context.sceneNames.length) {
      selectSceneAssets(available, context.sceneNames).forEach(append);
    } else {
      available
        .filter(asset => asset.category === "scenes" && !asset.isPositioning && relevant(asset))
        .forEach(append);
    }

    available
      .filter(asset => asset.category === "characters" && relevant(asset))
      .map((asset, order) => ({
        asset,
        order,
        lead: asset.isLead || entityNameMatches(asset, context.characterNames.slice(0, 1)),
        speaking: entityNameMatches(asset, context.speakingNames),
      }))
      .sort((left, right) => Number(right.lead) - Number(left.lead) || Number(right.speaking) - Number(left.speaking) || left.order - right.order)
      .forEach(item => append(item.asset));

    available
      .filter(asset => asset.category === "props" && relevant(asset))
      .forEach(append);
    available
      .filter(asset => asset.category === "generic" && relevant(asset))
      .forEach(append);
    return picked;
  }

  function hasOrderedCanonicalRefs(shot) {
    const metadata = shot?.metadata;
    return Number(metadata?.media_refs_version) === 1 && Array.isArray(metadata?.media_refs)
      && (metadata.media_refs_order_locked === true
        || normalizeReferenceAssets(metadata.media_refs).filter(asset => asset.isPositioning).length > 1);
  }

  function pendingReferenceSelectionReview(shot) {
    const review = shot?.metadata?.reference_selection_review;
    if (review?.required !== true) return null;
    if (review.reason !== "reference_image_limit" || ![9, 10].includes(review.limit)
        || !Number.isInteger(review.originalCount) || review.originalCount <= review.limit) {
      throw new Error("待确认素材标记无效，请核对故事板后再导入");
    }
    return review;
  }

  function reviewedShotImageRefs(shot, values) {
    const review = pendingReferenceSelectionReview(shot);
    const stored = shot?.metadata?.media_refs;
    if (!review || Number(shot?.metadata?.media_refs_version) !== 1 || !Array.isArray(stored)) {
      throw new Error("待确认镜头缺少完整素材记录，请核对后再导入");
    }
    const declared = normalizeReferenceAssets(stored);
    if (!stored.length || declared.length !== stored.length || stored.length > review.originalCount
        || declared.some(asset => !asset.referenceId || !asset.url)
        || stored.some((reference, index) => reference.order !== index)) {
      throw new Error("待确认镜头的素材记录或顺序不完整，请核对后再导入");
    }
    const primaryIndices = stored.map((reference, index) => reference.primary === true ? index : -1).filter(index => index >= 0);
    if (primaryIndices.length !== 1) {
      throw new Error("待确认镜头必须保留唯一主图，请核对后再导入");
    }
    const available = normalizeReferenceAssets(values);
    const ordered = declared.map(reference => {
      const found = available.find(asset => asset.referenceId === reference.referenceId
        && asset.url === reference.url && (!reference.assetId || asset.assetId === reference.assetId));
      if (!found) throw new Error("待确认镜头的参考图片不可用或绑定已改变：" + reference.name);
      return { ...found, name: reference.name, category: reference.category,
        isPositioning: reference.isPositioning, stationSignature: reference.stationSignature };
    });
    // Oversized candidates remain editable. Generation is gated separately;
    // preserving them here must never silently choose or discard a character.
    return decorateTaskMediaRefs(ordered).map((item, index) => ({ ...item,
      confirmed: true, primary: index === primaryIndices[0], order: index, fileAlias: `文件${index + 1}` }));
  }

  function selectCurrentShotImageRefs(task, values, shot = null, maxImages = null, options = {}) {
    if (pendingReferenceSelectionReview(shot)) return reviewedShotImageRefs(shot, values);
    const relation = shotCompatibilityRelation(shot);
    const available = normalizeReferenceAssets(values);
    const stored = shot?.metadata?.media_refs;
    const declared = normalizeReferenceAssets(Array.isArray(stored) ? stored : []);
    // A confirmed canonical group may span several stations. Its explicit
    // order defines @file aliases in the saved prompt; choosing just one station
    // or re-sorting the actors would silently bind those aliases to other images.
    // Legacy/unbound groups keep their existing automatic selection below.
    if (hasOrderedCanonicalRefs(shot)) {
      const limit = maxImages === null ? taskReferenceImageLimit(task, options) : Math.max(0, Math.floor(Number(maxImages) || 0));
      if (declared.length !== stored.length || declared.some(asset => !asset.referenceId)) {
        throw new Error("该镜头已确认的参考素材存在无效或重复记录，请核对后再导入");
      }
      if (declared.length > limit && options.allowReferenceSelectionReview !== true) {
        throw new Error(`该镜头已确认 ${declared.length} 张参考图片，超过 ${limit} 张上限，请核对后再导入`);
      }
      const primaries = stored.filter(reference => reference?.primary);
      const primary = normalizeReferenceAsset(primaries[0]);
      if (primaries.length !== 1 || !primary) {
        throw new Error("该镜头已确认的参考素材缺少唯一主图，请核对后再导入");
      }
      const ordered = declared.map(reference => {
        const found = available.find(asset => assetIdentity(asset) === assetIdentity(reference));
        if (!found) throw new Error("该镜头已确认的参考图片不可用，请刷新后核对：" + reference.name);
        return { ...found, name: reference.name, category: reference.category,
          isPositioning: reference.isPositioning, stationSignature: reference.stationSignature };
      });
      return decorateTaskMediaRefs(ordered).map((item, index) => ({
        ...item, confirmed: true, canonicalOrderConfirmed: true,
        primary: assetIdentity(item) === assetIdentity(primary),
        order: index, fileAlias: `文件${index + 1}`,
      }));
    }
    const manual = manualTaskAssets(available, relation.imageIds);
    // Current-shot rebuilds deliberately ignore stale project-level manual
    // images, except for an explicitly bound positioning image. Characters,
    // scenes and props must still be relevant to the current structured shot.
    const manualPositioning = manual.filter(asset => asset.isPositioning);
    const manualIdentities = new Set(manualPositioning.map(assetIdentity));
    const automatic = automaticTaskAssets(task, available, relation.excludedAssetNames);
    const relevant = [...manualPositioning, ...automatic.filter(asset => !manualIdentities.has(assetIdentity(asset)))];
    const positioning = relevant.filter(asset => asset.isPositioning);
    const ordered = [
      ...selectedTaskPositioning(task, positioning, manualPositioning),
      ...relevant.filter(asset => !asset.isPositioning),
    ];
    const limit = maxImages === null ? taskReferenceImageLimit(task, options) : Math.max(0, Math.floor(Number(maxImages) || 0));
    if (ordered.length > limit && options.allowReferenceSelectionReview !== true) {
      throw new Error(`当前分镜需要 ${ordered.length} 张参考图片，超过 ${limit} 张上限，请确认素材后再导入`);
    }
    return decorateTaskMediaRefs(ordered).map((item, index) => ({
      ...item,
      confirmed: true,
      primary: index === 0,
      order: index,
      fileAlias: `文件${index + 1}`,
    }));
  }

  function manualTaskAssets(values, imageIds = []) {
    const assets = normalizeReferenceAssets(values);
    const selected = [];
    const identities = new Set();
    for (const imageId of imageIds) {
      const asset = assets.find(candidate => assetIdentityKeys(candidate).includes(String(imageId || "").trim()));
      if (!asset) continue;
      const identity = assetIdentity(asset);
      if (identities.has(identity)) continue;
      identities.add(identity);
      selected.push(asset);
    }
    return selected;
  }

  function decorateTaskMediaRefs(values) {
    return normalizeReferenceAssets(values).map((asset, index) => ({
      kind: "image",
      name: asset.name,
      category: asset.category,
      role: mediaRefRole(asset.category),
      referenceId: asset.referenceId,
      assetId: asset.assetId,
      provider: asset.provider,
      providerFileId: asset.providerFileId,
      url: asset.url,
      sourceText: asset.sourceText,
      stationSignature: asset.stationSignature,
      isPositioning: asset.isPositioning,
      isLead: asset.isLead,
      primary: index === 0,
      order: index,
      fileAlias: `文件${index + 1}`,
    }));
  }

  function selectTaskMediaRefs(tasks, values, options = {}) {
    const unique = normalizeReferenceAssets(values);
    const shots = Array.isArray(options.shots) ? options.shots : [];
    return (Array.isArray(tasks) ? tasks : []).map((task, index) => {
      const explicitShot = shots[index] || task;
      if (pendingReferenceSelectionReview(explicitShot)) {
        const available = !unique.length && shots[index]
          && String(explicitShot.id || explicitShot.shot_id || "").trim()
          ? explicitShot.metadata.media_refs : unique;
        return reviewedShotImageRefs(explicitShot, available);
      }
      if (hasOrderedCanonicalRefs(explicitShot)) {
        // Canonical canvas import intentionally supplies no shared asset pool.
        // Its confirmed per-shot references remain the authoritative pool.
        const preserveConfirmed = options.preserveConfirmedRefs === true
          && explicitShot.metadata?.media_refs_order_locked === true;
        const available = preserveConfirmed || (!unique.length && shots[index]
          && String(explicitShot.id || explicitShot.shot_id || "").trim())
          ? explicitShot.metadata.media_refs : unique;
        return selectCurrentShotImageRefs(task, available, explicitShot, taskReferenceImageLimit(task, options), options);
      }
      const relation = shotCompatibilityRelation(shots[index]);
      const manual = manualTaskAssets(unique, relation.imageIds);
      const automatic = automaticTaskAssets(task, unique, relation.excludedAssetNames);
      const manualIdentities = new Set(manual.map(assetIdentity));
      const combined = [...manual, ...automatic.filter(asset => !manualIdentities.has(assetIdentity(asset)))];
      const positioning = combined.filter(asset => asset.isPositioning);
      const ordered = [
        ...selectedTaskPositioning(task, positioning, manual),
        ...combined.filter(asset => !asset.isPositioning),
      ];
      const limit = taskReferenceImageLimit(task, options);
      if (ordered.length > limit
          && options.allowReferenceSelectionReview !== true) {
        throw new Error(`当前分镜需要 ${ordered.length} 张参考图片，超过 ${limit} 张上限，请确认素材后再导入`);
      }
      return decorateTaskMediaRefs(ordered);
    });
  }

  function sameAsset(left, right) {
    if (!left || !right) return false;
    const pairs = [
      [left.referenceId || left.reference_id, right.referenceId || right.reference_id],
      [left.assetId || left.asset_id, right.assetId || right.asset_id],
      [left.providerFileId || left.provider_file_id, right.providerFileId || right.provider_file_id],
      [left.url, right.url],
    ];
    return pairs.some(([a, b]) => String(a || "") && String(a || "") === String(b || ""));
  }

  function storyboardShotIdentity(shot, index = 0) {
    const id = String(shot?.id || shot?.shot_id || "").trim();
    if (id) return `id:${id}`;
    return [
      `position:${Number.isFinite(Number(shot?.position)) ? Number(shot.position) : index}`,
      `title:${String(shot?.title || "").trim()}`,
      `prompt:${String(shot?.prompt || "").trim()}`,
      `duration:${Number(shot?.duration) || 5}`,
      `resolution:${String(shot?.resolution || "768P")}`,
      `ratio:${String(shot?.ratio || "16:9")}`,
    ].join("\u241f");
  }

  function taskFromStoryboardShot(shot, index = 0) {
    const details = shot?.details && typeof shot.details === "object" ? shot.details : {};
    const metadata = shot?.metadata && typeof shot.metadata === "object" ? shot.metadata : {};
    return {
      title: String(shot?.title || `镜头 ${index + 1}`),
      prompt: String(shot?.prompt || ""),
      shotNumber: normalizeShotNumber(details.shot_number || details.shotNumber || Number(shot?.position) + 1, index + 1),
      modelId: videoModelId(shot),
      duration: clamp(Math.ceil(Number(shot?.duration) || 5), 4, videoDurationLimit(videoModelId(shot))),
      resolution: normalizeVideoResolution(shot?.resolution, videoModelId(shot)),
      ratio: explicitRatio(shot?.ratio) || "16:9",
      details,
      metadata,
    };
  }

  function createTaskMediaBindings(tasks, values, shots = null, options = {}) {
    const candidates = normalizeReferenceAssets(values);
    const hasServerShotSource = Array.isArray(shots);
    if (hasServerShotSource && shots.some(shot => !shot || typeof shot !== "object")) {
      throw new Error("服务器故事板包含无效镜头，已停止建立素材确认关系");
    }
    const serverShots = hasServerShotSource ? shots : [];
    const sourceTasks = hasServerShotSource
      ? serverShots.map(taskFromStoryboardShot)
      : (Array.isArray(tasks) ? tasks : []);
    const resolved = selectTaskMediaRefs(sourceTasks, candidates, { ...options, shots: serverShots });
    return sourceTasks.map((task, index) => {
      const shot = serverShots[index] || null;
      const relation = shotCompatibilityRelation(shot);
      const automaticRefs = decorateTaskMediaRefs(automaticTaskAssets(task, candidates, relation.excludedAssetNames));
      const stored = shot?.metadata && Array.isArray(shot.metadata.media_refs)
        ? shot.metadata.media_refs
        : null;
      const normalizedStored = normalizeReferenceAssets(stored || []);
      const storedByManualOrder = manualTaskAssets(normalizedStored, relation.imageIds);
      const storedManualIdentities = new Set(storedByManualOrder.map(assetIdentity));
      const source = stored === null
        ? (resolved[index] || [])
        : [...storedByManualOrder, ...normalizedStored.filter(asset => !storedManualIdentities.has(assetIdentity(asset)))];
      const preserveConfirmed = options.preserveConfirmedRefs === true
        && shot?.metadata?.media_refs_order_locked === true && hasOrderedCanonicalRefs(shot);
      const resolvedSource = normalizeReferenceAssets(source).map(reference => {
        const candidate = !preserveConfirmed && candidates.find(item => sameAsset(item, reference));
        return candidate || reference;
      });
      // Old projects may contain the whole project asset library in media_refs.
      // Rebuild from the authoritative current shot instead of trusting that
      // historical list, so switching/reimporting cannot carry references over.
      const mediaRefs = stored === null
        ? normalizeReferenceAssets(resolvedSource)
        : selectCurrentShotImageRefs(task, resolvedSource, shot, taskReferenceImageLimit(task, options), options);
      const storedPrimary = stored?.find(reference => reference && reference.primary);
      const startReferenceId = String(shot?.start_reference_id || "");
      const primary = mediaRefs.find(reference => (
        (storedPrimary && sameAsset(reference, storedPrimary))
        || (startReferenceId && reference.referenceId === startReferenceId)
      )) || mediaRefs[0] || null;
      return {
        task,
        shot: shot || null,
        shotIdentity: shot ? storyboardShotIdentity(shot, index) : "",
        mediaRefs,
        primaryIdentity: primary ? assetIdentity(primary) : "",
        automaticRefs,
        excludedAssetNames: relation.excludedAssetNames,
      };
    });
  }

  function serializeMediaRefs(values, primaryIdentity = "") {
    const references = normalizeReferenceAssets(values).filter(reference => reference.referenceId);
    const chosenPrimary = references.find(reference => assetIdentity(reference) === primaryIdentity)
      || references[0]
      || null;
    return references.map((reference, order) => ({
      reference_id: reference.referenceId,
      asset_id: reference.assetId,
      name: reference.name,
      category: reference.category,
      url: reference.url,
      provider: reference.provider,
      provider_file_id: reference.providerFileId,
      role: reference.isPositioning ? "positioning" : mediaRefRole(reference.category),
      is_positioning: Boolean(reference.isPositioning),
      station_signature: reference.stationSignature,
      primary: Boolean(chosenPrimary && sameAsset(reference, chosenPrimary)),
      order,
    }));
  }

  function applyShotMediaBindings(shots, bindings) {
    const values = Array.isArray(shots) ? shots : [];
    const relations = Array.isArray(bindings) ? bindings : [];
    if (values.length !== relations.length) {
      throw new Error(`镜头与素材确认关系数量不一致（故事板 ${values.length} 镜，确认关系 ${relations.length} 镜）`);
    }
    const byShot = new Map();
    for (const [index, binding] of relations.entries()) {
      const identity = String(binding?.shotIdentity || (binding?.shot ? storyboardShotIdentity(binding.shot, index) : ""));
      if (!identity) throw new Error(`第 ${index + 1} 组素材确认关系缺少镜头身份`);
      if (byShot.has(identity)) throw new Error(`素材确认关系包含重复镜头身份：${identity}`);
      byShot.set(identity, binding);
    }
    return values.map((shot, index) => {
      const shotIdentity = storyboardShotIdentity(shot, index);
      const binding = byShot.get(shotIdentity);
      if (!binding) throw new Error(`镜头“${String(shot?.title || index + 1)}”没有对应的素材确认关系，已停止保存`);
      const mediaRefs = serializeMediaRefs(binding?.mediaRefs || [], binding?.primaryIdentity || "");
      const primary = mediaRefs.find(reference => reference.primary);
      const priorMetadata = shot?.metadata && typeof shot.metadata === "object" ? shot.metadata : {};
      const relation = shotCompatibilityRelation(shot);
      const selectedNames = new Set(mediaRefs.map(reference => normalizeCompatibilityName(reference.name)).filter(Boolean));
      const excludedAssetNames = compatibilityStringList([
        ...relation.excludedAssetNames,
        ...(Array.isArray(binding?.excludedAssetNames) ? binding.excludedAssetNames : []),
        ...normalizeReferenceAssets(binding?.automaticRefs || [])
          .filter(reference => !mediaRefs.some(selected => sameAsset(reference, selected)))
          .map(reference => reference.name),
      ]).filter(name => !selectedNames.has(normalizeCompatibilityName(name)));
      const {
        suggested_media_refs: _suggestedMediaRefs,
        suggestedMediaRefs: _legacySuggestedMediaRefs,
        image_ids: _legacyImageIds,
        excluded_asset_names: _legacyExcludedAssetNames,
        ...confirmedMetadata
      } = priorMetadata;
      return {
        ...shot,
        start_reference_id: primary?.reference_id || "",
        metadata: {
          ...confirmedMetadata,
          media_refs_version: 1,
          media_refs: mediaRefs,
          imageIds: mediaRefs.map(reference => reference.reference_id),
          excludedAssetNames,
        },
      };
    });
  }

  function toStoryboardShots(tasks, options = {}) {
    const values = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    // Import is an editing step, not a generation request. Keep the complete
    // per-shot set and mark oversized shots for the existing canvas review gate.
    const mediaRefs = selectTaskMediaRefs(values, options.referenceAssets,
      { ...options, allowReferenceSelectionReview: true });
    const skillIds = Array.isArray(options.skillIds) && options.skillIds.length
      ? options.skillIds.map(value => String(value || "").trim()).filter(Boolean)
      : ["ai-video-production", "video-prompt-optimizer"];
    return values.map((task, index) => {
      const references = mediaRefs[index] || [];
      const imageLimit = taskReferenceImageLimit(task, options);
      const primaryReference = references.find(reference => reference.referenceId);
      const confirmedReferences = serializeMediaRefs(
        references.filter(reference => reference.referenceId),
        primaryReference ? assetIdentity(primaryReference) : "",
      );
      // 分镜必须有稳定 ID：单集导入、覆盖、追加都靠它判断画布上是否已有同一镜头。
      // 工作流分镜的 source_scene_key 在同一故事板内唯一且跨保存稳定，优先采用。
      const sourceSceneKey = String(task?.metadata?.source_scene_key || "").trim();
      const stableId = sourceSceneKey ||
        String(task?.id || task?.shot_id || task?.metadata?.shot_id || "").trim() ||
        `${String(task?.metadata?.source_episode ?? task?.details?.episode ?? "")}-${index + 1}`;
      return {
        id: stableId,
        position: index,
        title: String(task.title || `镜头 ${index + 1}`).trim().slice(0, 100),
        prompt: String(task.prompt || "").trim().slice(0, 7000),
        duration: clamp(Math.ceil(Number(task.duration) || 5), 4, videoDurationLimit(videoModelId(task, options.modelId || options.model_id))),
        resolution: normalizeVideoResolution(task.resolution, videoModelId(task, options.modelId || options.model_id || "metaso:MiniMax-H3")),
        ratio: explicitRatio(task.ratio) || normalizeDefaultRatio(options.defaultRatio),
        skill_ids: skillIds,
        start_reference_id: "",
        end_reference_id: "",
        status: "draft",
        details: task.details && typeof task.details === "object" ? task.details : {},
        metadata: {
          ...(task.metadata && typeof task.metadata === "object" ? task.metadata : { format: "legacy-free-text" }),
          model_id: videoModelId(task, options.modelId || options.model_id || "metaso:MiniMax-H3"),
          imageIds: [],
          excludedAssetNames: [],
          suggested_media_refs: confirmedReferences,
          ...(confirmedReferences.length > imageLimit ? {
            media_refs_version: 1,
            media_refs: confirmedReferences,
            reference_selection_review: {
              required: true, reason: "reference_image_limit", limit: imageLimit,
              originalCount: confirmedReferences.length,
            },
          } : {}),
        },
      };
    });
  }

  function canvasNodeSize(node) {
    if (node?.type === "prompt") return { width: 900, height: 820 };
    if (["image", "video", "output"].includes(String(node?.type || ""))) return { width: 348, height: 276 };
    return { width: 380, height: 270 };
  }

  function placementOrigin(nodes) {
    if (!nodes.length) return { x: 560, y: 180 };
    const right = nodes.reduce((maximum, node) => Math.max(maximum, Number(node.x) + canvasNodeSize(node).width), 0);
    const top = nodes.reduce((minimum, node) => Math.min(minimum, Number(node.y) || 180), Number.POSITIVE_INFINITY);
    return { x: Math.max(560, right + 80), y: Number.isFinite(top) ? top : 180 };
  }

  function uniqueShotNumber(task, usedShots, cursor) {
    let number = normalizeShotNumber(task.shotNumber, cursor + 1);
    if (usedShots.has(number)) {
      number = Math.max(1, cursor + 1);
      while (usedShots.has(number)) number += 1;
    }
    usedShots.add(number);
    return number;
  }

  function taskNode(task, index, context) {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const suffix = `${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`;
    const shotNumber = uniqueShotNumber(task, context.usedShots, context.shotCursor);
    context.shotCursor = Math.max(context.shotCursor, shotNumber);
    const title = String(task.title || `视频${String(shotNumber).padStart(2, "0")}`)
      .replace(/^视频\d+/u, `视频${String(shotNumber).padStart(2, "0")}`)
      .slice(0, 48);
    const mediaRefs = context.mediaRefs[index] || [];
    return {
      id: `video-${suffix}`,
      type: "prompt",
      x: context.origin.x + column * 970,
      y: context.origin.y + row * 910,
      title,
      shotNumber,
      sourceEpisodeNumber: Number(task.details?.episode || task.metadata?.source_episode || task.metadata?.source?.episode || title.match(/^第\s*(\d+)\s*集/u)?.[1]) || 0,
      sourceShotNumber: Number(title.match(/分镜\s*(\d+)/u)?.[1] || task.details?.shot_number || task.details?.shotNumber) || 0,
      handoffBatch: context.batchNumber,
      prompt: composeTaskPrompt(task, mediaRefs),
      settings: {
        modelId: videoModelId(task, context.modelId || "auto"),
        skillId: "",
        mode: "image",
        sound: true,
        keepOriginalSound: true,
        duration: clamp(Math.ceil(Number(task.duration) || 5), 4, videoDurationLimit(videoModelId(task, context.modelId))),
        // The workbench re-infers non-manual values from the complete prompt.
        // Lock the already parsed per-shot values so a shared line such as
        // “全片 60 秒” cannot turn every individual shot into 15 seconds.
        durationSource: "manual",
        resolution: normalizeVideoResolution(task.resolution, videoModelId(task, context.modelId || "metaso:MiniMax-H3")),
        resolutionSource: "manual",
        ratio: task.ratio || "16:9",
        ratioSource: task.ratioSource || "default",
      },
      mediaRefs,
    };
  }

  function buildCanvasState(tasks, options = {}) {
    const existing = options.existing && typeof options.existing === "object" ? options.existing : {};
    const preserved = Array.isArray(existing.nodes) ? existing.nodes.filter(Boolean) : [];
    const existingPrompts = preserved.filter(node => node.type === "prompt");
    const usedShots = new Set(existingPrompts.map(node => normalizeShotNumber(node.shotNumber, 0)).filter(Boolean));
    const existingShotCursor = Math.max(
      Number(existing.shotNumberCursor) || 0,
      ...usedShots,
    );
    const batchNumber = Math.max(1, Math.floor(Number(existing.handoffBatchCursor) || 0) + 1);
    const imageRefs = selectTaskMediaRefs(tasks, options.referenceAssets, options);
    const voiceRefs = selectTaskVoiceRefs(tasks, options.voiceAssets);
    const mediaRefs = (Array.isArray(tasks) ? tasks : []).map((task, index) => {
      const shot = Array.isArray(options.shots) ? options.shots[index] : null;
      if (pendingReferenceSelectionReview(shot || task)) {
        return [...(imageRefs[index] || []), ...(voiceRefs[index] || [])]
          .map((item, order) => ({ ...item, order, fileAlias: `文件${order + 1}` }));
      }
      return mergeTaskReferenceMedia(imageRefs[index], voiceRefs[index], taskReferenceImageLimit(task, options),
        {modelId:videoModelId(task, options.modelId || options.model_id), allowReferenceSelectionReview:options.allowReferenceSelectionReview});
    });
    const context = {
      modelId: String(options.modelId || options.model_id || ""),
      origin: placementOrigin(preserved),
      usedShots,
      shotCursor: existingShotCursor,
      mediaRefs,
      batchNumber,
    };
    const promptNodes = tasks.map((task, index) => taskNode(task, index, context));
    const highestShot = Math.max(existingShotCursor, context.shotCursor);
    const focus = promptNodes[0];
    const zoom = existing.view && Number.isFinite(Number(existing.view.zoom)) ? Number(existing.view.zoom) : 0.82;
    return {
      ...existing,
      nodes: [...preserved, ...promptNodes],
      view: focus
        ? { panX: 80 - focus.x * zoom, panY: 110 - focus.y * zoom, zoom }
        : (existing.view || { panX: 40, panY: 40, zoom }),
      selectedId: focus?.id || existing.selectedId || "",
      selectedIds: focus ? [focus.id] : (Array.isArray(existing.selectedIds) ? existing.selectedIds : []),
      pendingFocusNodeId: focus?.id || "",
      outputPositions: existing.outputPositions && typeof existing.outputPositions === "object" ? existing.outputPositions : {},
      outputSizes: existing.outputSizes && typeof existing.outputSizes === "object" ? existing.outputSizes : {},
      outputNames: existing.outputNames && typeof existing.outputNames === "object" ? existing.outputNames : {},
      projectName: String(options.projectName || existing.projectName || "未命名视频项目").slice(0, 48),
      edgesVisible: false,
      edgeModeVersion: 3,
      minimapCollapsed: Boolean(existing.minimapCollapsed),
      composerMode: "image",
      composerExpanded: Boolean(existing.composerExpanded),
      shotNumberCursor: highestShot,
      handoffBatchCursor: batchNumber,
    };
  }

  global.DreammanStoryboardHandoff = Object.freeze({
    parseHeadingNumber,
    explicitDuration,
    explicitResolution,
    normalizeVideoResolution,
    parseStoryboardTasks,
    parseStructuredStoryboard,
    normalizeReferenceAsset,
    normalizeReferenceAssets,
    normalizeVoiceAsset,
    normalizeVoiceAssets,
    assetIdentity,
    storyboardShotIdentity,
    taskFromStoryboardShot,
    taskReferenceImageLimit,
    shotCompatibilityRelation,
    automaticTaskAssets,
    manualTaskAssets,
    selectTaskMediaRefs,
    taskSpeakingCharacterNames,
    selectTaskVoiceRefs,
    mergeTaskReferenceMedia,
    stripIdentityDirection,
    stripManagedPromptSections,
    exactTaskDialogue,
    composeTaskPrompt,
    selectCurrentShotImageRefs,
    createTaskMediaBindings,
    serializeMediaRefs,
    applyShotMediaBindings,
    toStoryboardShots,
    buildCanvasState,
  });
})(typeof window === "undefined" ? globalThis : window);
