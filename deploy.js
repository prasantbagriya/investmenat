import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const archiver = require('archiver');
import ftp from 'basic-ftp';
import https from 'https';

const ZIP_NAME = 'investmant_upload.zip';

async function createZip() {
    return new Promise((resolve, reject) => {
        console.log("Creating ZIP archive...");
        const output = fs.createWriteStream(ZIP_NAME);
        const { ZipArchive } = require('archiver');
        const archive = new ZipArchive({ zlib: { level: 9 } });

        output.on('close', () => {
            console.log(`ZIP created successfully! Size: ${(archive.pointer() / 1024 / 1024).toFixed(2)} MB`);
            resolve();
        });

        archive.on('error', (err) => {
            reject(err);
        });

        archive.pipe(output);

        // Add built frontend files
        if (fs.existsSync('dist')) {
            archive.directory('dist/', 'dist');
            console.log('✓ dist/ directory added');
        }

        // Add server and wrapper files (NEVER package .env, serviceAccountKey.json, or source maps!)
        const filesToAdd = [
            'server.js',
            'server.cjs',
            '.htaccess',
            'package.json',
            'package-lock.json'
        ];

        filesToAdd.forEach(file => {
            if (fs.existsSync(file)) {
                archive.file(file, { name: file });
                console.log(`✓ ${file} added`);
            } else {
                console.warn(`⚠️ Warning: ${file} not found!`);
            }
        });

        archive.finalize();
    });
}

import crypto from 'crypto';

async function uploadAndExtract() {
    const ftpHost = process.env.DEPLOY_FTP_HOST;
    const ftpUser = process.env.DEPLOY_FTP_USER;
    const ftpPassword = process.env.DEPLOY_FTP_PASSWORD;
    const deployUrl = process.env.DEPLOY_EXTRACT_BASE_URL || '';

    if (!ftpHost || !ftpUser || !ftpPassword || !deployUrl) {
        throw new Error('Missing required env vars: DEPLOY_FTP_HOST, DEPLOY_FTP_USER, DEPLOY_FTP_PASSWORD, DEPLOY_EXTRACT_BASE_URL');
    }

    const extractToken = crypto.randomBytes(32).toString('hex');
    const client = new ftp.Client();
    try {
        console.log("Connecting to FTPS server...");
        await client.access({
            host: ftpHost,
            user: ftpUser,
            password: ftpPassword,
            secure: true
        });

        console.log("Navigating to root directory...");
        try { await client.cd(".."); } catch (e) { console.log("Failed to cd to ..", e.message); }
        console.log("Ensuring nodejs-investmant directory exists...");
        await client.ensureDir("nodejs-investmant");

        console.log("Uploading investmant_upload.zip...");
        client.trackProgress(info => {
            console.log(`Uploaded ${(info.bytes / 1024 / 1024).toFixed(2)} MB`);
        });
        await client.uploadFrom(ZIP_NAME, ZIP_NAME);
        client.trackProgress();

        console.log("Navigating to public_html...");
        await client.cd("/public_html");

        const phpFileName = `unzip-${crypto.randomBytes(8).toString('hex')}.php`;
        const phpCode = `<?php
header('Content-Type: text/plain');
$expected = '${extractToken}';
$provided = $_GET['token'] ?? '';
if (!hash_equals($expected, $provided)) {
    http_response_code(403);
    die('Forbidden');
}

$zipFile = '../nodejs-investmant/investmant_upload.zip';
$extractPath = '../nodejs-investmant/';

if (!file_exists($zipFile)) {
    @unlink(__FILE__);
    die("Error: ZIP file not found.");
}

$zip = new ZipArchive;
if ($zip->open($zipFile) === TRUE) {
    if (!file_exists($extractPath)) {
        mkdir($extractPath, 0755, true);
    }
    $zip->extractTo($extractPath);
    $zip->close();
    @unlink($zipFile);
    echo "Success: Unzipped and removed archive.\\n";

    $restartFile = $extractPath . 'tmp/restart.txt';
    if (!file_exists($extractPath . 'tmp')) {
        mkdir($extractPath . 'tmp', 0755, true);
    }
    file_put_contents($restartFile, time());
    echo "Success: Application restart triggered.\\n";
} else {
    http_response_code(500);
    echo "Error: Failed to open ZIP archive.\\n";
}
@unlink(__FILE__);
?>`;

        fs.writeFileSync(phpFileName, phpCode);

        console.log("Uploading one-time extractor...");
        await client.uploadFrom(phpFileName, phpFileName);

        const triggerUrl = `${deployUrl.replace(/\/$/, '')}/${phpFileName}?token=${extractToken}`;
        console.log("Triggering one-time extraction script via HTTPS GET...");
        await new Promise((resolve, reject) => {
            https.get(triggerUrl, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    console.log("\n=== Extraction Response ===\n" + data + "\n===========================\n");
                    resolve();
                });
            }).on('error', reject);
        });

        try {
            fs.unlinkSync(ZIP_NAME);
            fs.unlinkSync(phpFileName);
        } catch (e) {}
    } catch (err) {
        console.error("Deployment failed:", err.message || err);
        throw err;
    } finally {
        client.close();
    }
}

async function main() {
    await createZip();
    await uploadAndExtract();
}

main();
