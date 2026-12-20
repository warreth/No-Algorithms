import fs from 'fs/promises';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const TARGETS = [
    { name: 'chrome', ext: 'zip' },
    { name: 'firefox', ext: 'xpi' }
];

function createArchive(buildDir, outFile) {
    if (process.platform === 'win32') {
        const escapedSrc = buildDir.replace(/'/g, "''");
        const escapedDest = outFile.replace(/'/g, "''");
        const psScript = [
            "Add-Type -AssemblyName System.IO.Compression",
            "Add-Type -AssemblyName System.IO.Compression.FileSystem",
            `$src = (Resolve-Path '${escapedSrc}').Path`,
            `$dest = '${escapedDest}'`,
            "if (Test-Path $dest) { Remove-Item $dest -Force }",
            "$zip = [System.IO.Compression.ZipFile]::Open($dest, [System.IO.Compression.ZipArchiveMode]::Create)",
            "try {",
            "  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {",
            "    $rel = $_.FullName.Substring($src.Length + 1).Replace('\\', '/')",
            "    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null",
            "  }",
            "} finally { $zip.Dispose() }"
        ].join('; ');
        execSync(`powershell -NoProfile -Command "${psScript}"`, { stdio: 'inherit' });
        return Promise.resolve();
    }

    execSync(`zip -rq "${outFile}" .`, {
        cwd: buildDir,
        stdio: 'inherit'
    });
    return Promise.resolve();
}

async function main() {
    console.log('Packing extensions...');

    console.log('Running build before packing...');
    execSync('npm run build:all', { cwd: ROOT_DIR, stdio: 'inherit' });

    let failed = false;

    for (const target of TARGETS) {
        const buildDir = path.join(ROOT_DIR, 'build', target.name);
        const outFile = path.join(ROOT_DIR, 'build', `${target.name}.${target.ext}`);

        console.log(`Archiving ${target.name} to ${outFile}...`);

        try {
            await fs.rm(outFile, { force: true });
            await createArchive(buildDir, outFile);
            console.log(`Created ${outFile}`);
        } catch (error) {
            failed = true;
            console.error(`Failed to pack ${target.name}:`, error.message);
        }
    }

    if (failed) {
        process.exit(1);
    }

    console.log('Packing complete.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
