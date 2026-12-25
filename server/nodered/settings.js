/**
 * Node-RED settings for SiteJanitor.
 *
 * What this file does on top of Node-RED's defaults:
 *   1. Locks the editor behind a sign-in (user "admin").
 *   2. Hands flows the SiteJanitor flow key, and nothing stronger.
 *   3. Puts a starter flow in place the first time Node-RED runs.
 *
 * Guide: README.md in this folder.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Where Node-RED keeps your flows. In Docker this is the host folder data/nodered.
const userDir = process.env.SITEJANITOR_NODERED_DIR || '/data';
// Where the SiteJanitor server left the flow key. In Docker: the host folder data/flow.
const flowKeyFile = process.env.SITEJANITOR_FLOW_KEY_FILE || '/sitejanitor-flow/flow-key.txt';

function readText(file) {
    try {
        return fs.readFileSync(file, 'utf8').trim();
    } catch (error) {
        return '';
    }
}

// ── 2. The flow key ─────────────────────────────────────────────────────────
// Flows read it with env.get('SITEJANITOR_FLOW_KEY'). It can read every API
// and write derived datasets; it cannot change an API. The admin key is
// never given to Node-RED.
if (!process.env.SITEJANITOR_FLOW_KEY) {
    process.env.SITEJANITOR_FLOW_KEY = readText(flowKeyFile);
}
if (!process.env.SITEJANITOR_FLOW_KEY) {
    console.warn(`[SiteJanitor] No flow key found (looked in ${flowKeyFile}). Flows will not be able to reach SiteJanitor.`);
}
process.env.SITEJANITOR_URL = (process.env.SITEJANITOR_URL || 'http://app:8000').replace(/\/+$/, '');
process.env.SITEJANITOR_MQTT_HOST = process.env.SITEJANITOR_MQTT_HOST || 'mqtt';
process.env.SITEJANITOR_MQTT_PORT = process.env.SITEJANITOR_MQTT_PORT || '1883';

// ── 1. The editor sign-in ───────────────────────────────────────────────────
// Whoever can open the editor can run code in this container, so it is never
// left open. Password: NODE_RED_PASSWORD, or one generated on first start.
const editorUser = 'admin';
let editorPassword = (process.env.NODE_RED_PASSWORD || '').trim();
if (!editorPassword) {
    const passwordFile = path.join(userDir, 'editor-password.txt');
    editorPassword = readText(passwordFile);
    if (!editorPassword) {
        editorPassword = crypto.randomBytes(18).toString('base64url');
        fs.mkdirSync(userDir, { recursive: true });
        fs.writeFileSync(passwordFile, editorPassword + '\n', { mode: 0o600 });
    }
    console.log(`[SiteJanitor] Node-RED editor: user "${editorUser}", password in ${passwordFile}`);
}

function sameText(a, b) {
    // Compare in constant time, so a password cannot be guessed bit by bit.
    const left = crypto.createHash('sha256').update(String(a)).digest();
    const right = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(left, right);
}

const editor = { username: editorUser, permissions: '*' };

// ── 3. The starter flow ─────────────────────────────────────────────────────
// Only when there are no flows yet; your own flows are never overwritten.
// The login file that goes with it holds a placeholder, ${SITEJANITOR_FLOW_KEY},
// not the key itself; Node-RED fills it in from the environment when it runs.
const flowFile = path.join(userDir, 'flows.json');
const starter = path.join(__dirname, 'flows', 'starter.json');
if (!fs.existsSync(flowFile) && fs.existsSync(starter)) {
    try {
        fs.mkdirSync(userDir, { recursive: true });
        fs.copyFileSync(starter, flowFile);
        fs.copyFileSync(path.join(__dirname, 'flows', 'starter-credentials.json'), path.join(userDir, 'flows_cred.json'));
        console.log('[SiteJanitor] Starter flow installed.');
    } catch (error) {
        console.warn(`[SiteJanitor] Could not install the starter flow: ${error.message}`);
    }
}

module.exports = {
    flowFile: 'flows.json',
    flowFilePretty: true,
    uiPort: process.env.PORT || 1880,

    adminAuth: {
        type: 'credentials',
        sessionExpiryTime: 7 * 24 * 60 * 60, // sign in again after a week
        users: (username) => Promise.resolve(username === editorUser ? editor : null),
        authenticate: (username, password) =>
            Promise.resolve(username === editorUser && sameText(password, editorPassword) ? editor : null),
        default: () => Promise.resolve(null), // nothing without signing in
    },

    // Function nodes cannot pull in extra npm modules on their own.
    functionExternalModules: false,
    // Flows keep their variables in memory; "file" survives restarts if you ask for it.
    contextStorage: {
        default: { module: 'memory' },
        file: { module: 'localfilesystem' },
    },

    editorTheme: {
        page: { title: 'SiteJanitor flows' },
        header: { title: 'SiteJanitor flows' },
        // A git history of your flows. Off by default; NODE_RED_ENABLE_PROJECTS=true turns it on.
        projects: { enabled: process.env.NODE_RED_ENABLE_PROJECTS === 'true' },
        tours: false,
    },

    logging: {
        console: { level: 'info', metrics: false, audit: false },
    },
};
