import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('../plugin/speaking-chunks/', import.meta.url);
const readJson = name => JSON.parse(readFileSync(new URL(name, root), 'utf8'));

function filesUnder(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

test('plugin manifest uses the portable Agent Plugins schema and approved listing values', () => {
  const manifest = readJson('plugin.json');
  assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(manifest.name, 'speaking-chunks');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.extensions['com.openai'].interface.displayName, '词块开口说');
  assert.ok([...manifest.extensions['com.openai'].interface.shortDescription].length <= 30);
  assert.equal(manifest.extensions['com.openai'].interface.category, 'Education & Research');
});

test('MCP config launches the contained stdio server', () => {
  const config = readJson('mcp.json');
  assert.equal(config.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
  assert.deepEqual(Object.keys(config.mcpServers), ['speaking-chunks']);
  assert.equal(config.mcpServers['speaking-chunks'].type, 'stdio');
  assert.deepEqual(config.mcpServers['speaking-chunks'].args, ['${PLUGIN_ROOT}/dist/index.js']);
});

test('installed MCP bundle loads without package dependencies', () => {
  const entry = new URL('dist/index.js', root);
  assert.ok(statSync(entry).isFile());
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import(${JSON.stringify(entry.href)}).then(() => console.log('loaded'))`
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /loaded/);
});

test('bundled skill has matching portable frontmatter', () => {
  const skill = readFileSync(new URL('skills/speaking-coach/SKILL.md', root), 'utf8');
  assert.match(skill, /^---\r?\nname: speaking-coach\r?\ndescription: .+\r?\n---/);
  assert.match(skill, /explicit|明确/);
});

test('plugin icon is a square usable PNG', () => {
  const icon = readFileSync(new URL('assets/kuaikuai.png', root));
  assert.equal(icon.subarray(1, 4).toString(), 'PNG');
  const width = icon.readUInt32BE(16);
  const height = icon.readUInt32BE(20);
  assert.equal(width, height);
  assert.ok(width >= 48 && width <= 4096);
  assert.ok(icon.length <= 5 * 1024 * 1024);
});

test('plugin package excludes secrets, databases, dependencies, and unrelated files', () => {
  const rootPath = decodeURIComponent(root.pathname).replace(/^\/(.:)/, '$1');
  const files = filesUnder(rootPath).map(path => relative(rootPath, path).replaceAll('\\', '/'));
  assert.equal(files.some(file => /(^|\/)(node_modules|data)(\/|$)/.test(file)), false);
  assert.equal(files.some(file => /\.(sqlite|db|env)$/i.test(file)), false);
  assert.equal(files.some(file => /token|secret|password/i.test(file)), false);
  for (const file of files) assert.ok(statSync(join(rootPath, file)).isFile());
});
