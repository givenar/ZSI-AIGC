const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const configPaths = [
  path.join(process.cwd(), 'configs', 'config.yaml'),
  path.join(process.cwd(), 'config.yaml'),
  path.join(__dirname, '..', '..', 'configs', 'config.yaml'),
];

// 部署到云托管时，数据库/存储/CORS 用环境变量覆盖配置文件中的本地相对路径
function applyEnvOverrides(cfg) {
  const env = process.env;
  if (env.NA_DB_PATH) {
    cfg.database = { ...cfg.database, path: env.NA_DB_PATH };
  }
  if (env.NA_STORAGE_PATH) {
    cfg.storage = { ...cfg.storage, local_path: env.NA_STORAGE_PATH };
  }
  if (env.NA_CORS_ORIGINS) {
    const list = env.NA_CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
    if (list.length) cfg.server = { ...cfg.server, cors_origins: list };
  }
  return cfg;
}

function loadConfig() {
  let raw = null;
  for (const p of configPaths) {
    if (fs.existsSync(p)) {
      raw = fs.readFileSync(p, 'utf8');
      break;
    }
  }
  if (!raw) {
    throw new Error('Config file not found: configs/config.yaml');
  }
  const parsed = yaml.load(raw);
  if (!parsed?.app?.name) {
    throw new Error('Invalid config: missing app section');
  }
  return applyEnvOverrides(parsed);
}

module.exports = { loadConfig };
