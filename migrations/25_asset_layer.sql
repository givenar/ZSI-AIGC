-- 资产层：把人物 / 场景 / 道具统一成"可编号、可确认、可被分镜按名字引用"的资产条目。
-- 设计说明：
--   code         资产编号（CHAR_001 / SCENE_001 / PROP_001），分镜引用与跨集复用的稳定标识
--   aliases      JSON 数组，剧本里的其它称呼（"陆工"、"老陆"），提取时用于合并同一个人
--   image_prompt 资产描述段（只写主体长什么样，不含风格与模板），生图时与风格、默认模板三段拼装
--   episodes     JSON 数组，该资产出现在哪些集（["E01","E02"]），用于"只生成这一集要用的资产"
--   asset_status draft = 待确认，confirmed = 已确认（转分镜门禁只看这个字段）

ALTER TABLE characters ADD COLUMN code TEXT;
ALTER TABLE characters ADD COLUMN aliases TEXT;
ALTER TABLE characters ADD COLUMN image_prompt TEXT;
ALTER TABLE characters ADD COLUMN episodes TEXT;
ALTER TABLE characters ADD COLUMN asset_status TEXT DEFAULT 'draft';

ALTER TABLE scenes ADD COLUMN code TEXT;
ALTER TABLE scenes ADD COLUMN aliases TEXT;
ALTER TABLE scenes ADD COLUMN image_prompt TEXT;
ALTER TABLE scenes ADD COLUMN episodes TEXT;
ALTER TABLE scenes ADD COLUMN asset_status TEXT DEFAULT 'draft';

ALTER TABLE props ADD COLUMN code TEXT;
ALTER TABLE props ADD COLUMN aliases TEXT;
ALTER TABLE props ADD COLUMN image_prompt TEXT;
ALTER TABLE props ADD COLUMN episodes TEXT;
ALTER TABLE props ADD COLUMN asset_status TEXT DEFAULT 'draft';

-- 存量资产回填编号与确认状态：老数据都是人工建的，直接视为已确认，避免升级后被门禁拦住
UPDATE characters
SET code = 'CHAR_' || substr('000' || id, -3),
    asset_status = COALESCE(NULLIF(asset_status, ''), 'confirmed')
WHERE code IS NULL AND deleted_at IS NULL;

UPDATE scenes
SET code = 'SCENE_' || substr('000' || id, -3),
    asset_status = COALESCE(NULLIF(asset_status, ''), 'confirmed')
WHERE code IS NULL AND deleted_at IS NULL;

UPDATE props
SET code = 'PROP_' || substr('000' || id, -3),
    asset_status = COALESCE(NULLIF(asset_status, ''), 'confirmed')
WHERE code IS NULL AND deleted_at IS NULL;
