import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function normalizeRoot(root) {
  return root instanceof URL ? fileURLToPath(root) : resolve(root);
}

export function validatePlugin(root) {
  const rootPath = normalizeRoot(root);
  const manifest = readJson(join(rootPath, 'plugin.json'));
  const mcp = readJson(join(rootPath, 'mcp.json'));
  const ui = manifest.extensions?.['com.openai']?.interface;

  requireCondition(manifest.$schema === PLUGIN_SCHEMA, 'plugin.json uses an unsupported schema');
  requireCondition(manifest.name === 'speaking-chunks', 'plugin name must be speaking-chunks');
  requireCondition(/^\d+\.\d+\.\d+$/.test(manifest.version), 'plugin version must use semantic versioning');
  requireCondition(ui?.displayName === '词块开口说', 'plugin display name is missing');
  requireCondition([...ui.shortDescription].length <= 30, 'short description exceeds 30 characters');
  requireCondition(ui.category === 'Education & Research', 'plugin category is invalid');

  requireCondition(mcp.$schema === MCP_SCHEMA, 'mcp.json uses an unsupported schema');
  requireCondition(Object.keys(mcp.mcpServers ?? {}).join(',') === 'speaking-chunks', 'exactly one speaking-chunks MCP server is required');
  const server = mcp.mcpServers['speaking-chunks'];
  requireCondition(server.type === 'stdio', 'MCP server must use stdio');
  requireCondition(server.command === 'node', 'MCP server must launch with node');
  requireCondition(server.args?.[0] === '${PLUGIN_ROOT}/dist/index.js', 'MCP entry point must use the bundled plugin server');

  const skillPath = join(rootPath, 'skills', 'speaking-coach', 'SKILL.md');
  const skill = readFileSync(skillPath, 'utf8');
  requireCondition(/^---\r?\nname: speaking-coach\r?\ndescription: .+\r?\n---/.test(skill), 'bundled skill frontmatter is invalid');
  requireCondition(/explicit confirmation/.test(skill), 'bundled skill must require confirmation before saving');

  const sourceSkillPath = resolve(rootPath, '..', '..', 'skills', 'speaking-coach', 'SKILL.md');
  const sourceSkill = readFileSync(sourceSkillPath, 'utf8');
  requireCondition(skill.replaceAll('\r\n', '\n') === sourceSkill.replaceAll('\r\n', '\n'), 'bundled skill has drifted from the source skill');

  const icon = readFileSync(join(rootPath, 'assets', 'kuaikuai.png'));
  requireCondition(icon.subarray(1, 4).toString() === 'PNG', 'plugin icon must be PNG');
  const width = icon.readUInt32BE(16);
  const height = icon.readUInt32BE(20);
  requireCondition(width === height && width >= 48 && width <= 4096, 'plugin icon must be square and 48–4096 pixels');
  requireCondition(icon.length <= 5 * 1024 * 1024, 'plugin icon exceeds 5 MiB');

  const files = listFiles(rootPath).map(path => relative(rootPath, path).replaceAll('\\', '/'));
  for (const file of files) {
    requireCondition(!/(^|\/)(node_modules|data)(\/|$)/.test(file), `forbidden directory in plugin: ${file}`);
    requireCondition(!/\.(sqlite|db|env)$/i.test(file), `database or environment file in plugin: ${file}`);
    requireCondition(!/token|secret|password/i.test(file), `possible secret-bearing file in plugin: ${file}`);
    requireCondition(statSync(join(rootPath, file)).isFile(), `unexpected package entry: ${file}`);
  }

  return { name: manifest.name, version: manifest.version, files: files.sort() };
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'speaking-chunks');
  const result = validatePlugin(process.argv[2] ?? defaultRoot);
  console.log(`Validated ${result.name}@${result.version} (${result.files.length} files)`);
}
