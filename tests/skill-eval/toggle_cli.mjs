import { setSkill } from './skill_toggle.mjs';
const [, , key, state] = process.argv;
if (!key || !state) { console.error('用法: node toggle_cli.mjs <script|storyboard|asset> <on|off>'); process.exit(2); }
await setSkill([key], state === 'on');
console.log('skill', key, '->', state);