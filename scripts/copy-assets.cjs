const { copyFile, mkdir } = require('node:fs/promises');
const { dirname, join } = require('node:path');

async function copyAssets() {
    const output = join(__dirname, '../out');
    await mkdir(output, { recursive: true });
    const mermaidPackage = require.resolve('mermaid/package.json');
    await copyFile(join(dirname(mermaidPackage), 'dist/mermaid.min.js'), join(output, 'mermaid.min.js'));
    await copyFile(join(dirname(mermaidPackage), 'LICENSE'), join(output, 'mermaid.LICENSE'));
}

copyAssets().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
