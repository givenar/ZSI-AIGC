-- 分镜音效字段
-- 视频提示词需要单独的声音层（环境声/拟音），此前只能挤在 atmosphere 里，
-- 而 atmosphere 本应只写光线，混写会导致「声音」被当成画面内容画进图里。

ALTER TABLE storyboards ADD COLUMN sound_effect TEXT;
