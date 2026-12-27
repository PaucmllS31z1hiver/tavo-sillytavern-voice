import {
    DEFAULT_PROMPT,
    MODULE_NAME,
    PROMPT_KEY,
    VERSION,
    buildAudioSegments,
    buildTimeline,
    extractReading,
    formatTime,
    getActiveReplyText,
    makeAudioRequestBody,
    mergeVoiceSettings,
    migratePromptSettings,
    playInOrder,
    sanitizeReadableText,
    showReadingBlocks,
    stripReadingBlocksFromMessage,
    timelinePosition,
    timelineTarget
} from './core.js?v=0.3.10';

const DEFAULT_SETTINGS = {
    baseUrl: 'https://www.nengpa.com/v1',
    apiKey: '',
    model: 'speech-2.8-hd',
    playbackMode: 'all',
    audioFormat: 'wav',
    sampleRate: 32000,
    speed: 1,
    dialogueSpeed: 1,
    languageBoost: 'Chinese',
    contextHideStructure: true,
    voices: {
        narrator: 'moss_audio_46b3651e-a85e-11f1-8957-ba6628da9bfd',
        protagonist: 'moss_audio_cbb39430-a862-11f1-aa1d-d2651eedd987',
        heroine1: 'moss_audio_499a9275-a861-11f1-b7bb-b695f68c934a',
        heroine2: 'moss_audio_1d309c5c-a1ff-11f1-acee-26b6a8502990',
        heroine3: 'moss_audio_54ffe2af-a030-11f1-8957-ba6628da9bfd',
        heroine4: 'moss_audio_40e2f4fa-a201-11f1-a626-8a59b47fb1f9',
        maleNpc1: 'moss_audio_cbb39430-a862-11f1-aa1d-d2651eedd987',
        maleNpc2: 'moss_audio_0bcb90c6-a204-11f1-b06d-eaacce949834',
        femaleNpc1: 'moss_audio_499a9275-a861-11f1-b7bb-b695f68c934a',
        femaleNpc2: 'moss_audio_1d309c5c-a1ff-11f1-acee-26b6a8502990'
    },
    promptEnabled: false,
    promptPosition: 0,
    promptRole: 0,
    promptDepth: 4,
    prompt: DEFAULT_PROMPT
};

const VOICE_PRESETS = [
    ['旁白（女5分钟）', 'moss_audio_46b3651e-a85e-11f1-8957-ba6628da9bfd'],
    ['旁白（女）', 'moss_audio_485c1515-a203-11f1-aff1-6e4b0c54af8d'],
    ['苏青（稳定语气）', 'moss_audio_cbb39430-a862-11f1-aa1d-d2651eedd987'],
    ['苏青（5分钟）', 'moss_audio_0e4e8613-a85f-11f1-acee-26b6a8502990'],
    ['苏青（男）', 'moss_audio_f135398f-a201-11f1-aff1-6e4b0c54af8d'],
    ['陈洛', 'moss_audio_8bec2991-a85f-11f1-ac4a-de88e9c22e4a'],
    ['赵牧', 'moss_audio_d70fd7a2-a85f-11f1-aff1-6e4b0c54af8d'],
    ['老宝玉', 'moss_audio_e184495d-a203-11f1-b06d-eaacce949834'],
    ['老宝玉（5分钟）', 'moss_audio_ddb30f20-a861-11f1-8f51-7270dd4a9232'],
    ['无极魔尊', 'moss_audio_d938076b-a439-11f1-b06d-eaacce949834'],
    ['齐静春', 'moss_audio_2d829f1b-a202-11f1-aff1-6e4b0c54af8d'],
    ['韩立', 'moss_audio_0bcb90c6-a204-11f1-b06d-eaacce949834'],
    ['苏倩（5分钟）', 'moss_audio_499a9275-a861-11f1-b7bb-b695f68c934a'],
    ['虞寻歌2.0', 'moss_audio_fc774bdd-a438-11f1-a626-8a59b47fb1f9'],
    ['虞寻歌（工作室）', 'moss_audio_560428c9-a435-11f1-8957-ba6628da9bfd'],
    ['星宿年轻音色', 'moss_audio_cc1df167-a434-11f1-aa1d-d2651eedd987'],
    ['虞寻歌', 'moss_audio_1d309c5c-a1ff-11f1-acee-26b6a8502990'],
    ['苏倩', 'moss_audio_54ffe2af-a030-11f1-8957-ba6628da9bfd'],
    ['商心慈', 'moss_audio_40e2f4fa-a201-11f1-a626-8a59b47fb1f9'],
    ['阎冰卿', 'moss_audio_7d6cd64a-a200-11f1-ac4a-de88e9c22e4a'],
    ['星宿仙尊', 'moss_audio_a82f1e07-a439-11f1-8900-9edb4a3ef07d'],
    ['文思月', 'moss_audio_aa208aaa-a1ff-11f1-94de-e22cb72c308c'],
    ['慕沛灵', 'moss_audio_7ecde524-a201-11f1-94de-e22cb72c308c'],
    ['梅凝', 'moss_audio_be8ada8f-a203-11f1-bcbd-9a2b20d980c0'],
    ['白凝冰', 'moss_audio_b78aaac7-a204-11f1-bf36-dabba993c40d']
];

const context = globalThis.SillyTavern?.getContext?.();
if (!context) {
    console.error('Tavo Voice Player: SillyTavern context is unavailable.');
    throw new Error('SillyTavern context is unavailable');
}

const storedSettings = context.extensionSettings[MODULE_NAME] || {};
const settings = mergeSettings(DEFAULT_SETTINGS, storedSettings);
context.extensionSettings[MODULE_NAME] = settings;

let settingsPanel;
let activeSession = null;
let audioContext;
const memoryAudioCache = new Map();
const memoryReadingCache = new Map();
const activeCacheWrites = new Set();
let playbackRequest = 0;

function mergeSettings(defaults, stored) {
    const result = { ...defaults, ...(stored || {}) };
    result.voices = mergeVoiceSettings(defaults.voices, stored);
    delete result.narratorVoice;
    delete result.dialogueVoice;
    delete result.protagonistVoice;
    delete result.heroineVoice;
    delete result.maleNpcVoice;
    delete result.femaleNpcVoice;
    return result;
}

function getPath(object, path) {
    return path.split('.').reduce((value, key) => value?.[key], object);
}

function setPath(object, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const parent = keys.reduce((node, key) => {
        if (!node[key] || typeof node[key] !== 'object') node[key] = {};
        return node[key];
    }, object);
    parent[last] = value;
}

function buildPrompt() {
    const open = settings.contextHideStructure ? '<!--MINIMAX_TTS' : '[[MINIMAX_TTS]]';
    const close = settings.contextHideStructure ? '-->' : '[[/MINIMAX_TTS]]';
    const prompt = String(settings.prompt || DEFAULT_PROMPT);
    return prompt
        .replaceAll('{{OPEN_MARKER}}', open)
        .replaceAll('{{CLOSE_MARKER}}', close)
        .replaceAll('<!--MINIMAX_TTS', open)
        .replaceAll('-->', close);
}

let promptDefaults = { prompt: DEFAULT_PROMPT };

async function loadPromptDefaults() {
    const read = async file => {
        const response = await fetch(new URL(file, import.meta.url));
        if (!response.ok) throw new Error('Could not load ' + file);
        return (await response.text()).trim();
    };
    try {
        const [split, performance] = await Promise.all([
            read('./prompt-splitting.txt'),
            read('./prompt-performance.txt')
        ]);
        const readable = value => value
            .replaceAll('{{OPEN_MARKER}}', '<!--MINIMAX_TTS')
            .replaceAll('{{CLOSE_MARKER}}', '-->');
        promptDefaults = { prompt: [readable(split), readable(performance)].filter(Boolean).join('\n\n') };
    } catch (error) {
        console.error('Tavo Voice Player: prompt defaults failed to load', error);
    }

    migratePromptSettings(settings, storedSettings, promptDefaults, DEFAULT_PROMPT);
    // Keep the migrated version in the live settings object so later saves do not
    // re-append rules that the user has deliberately edited or removed.
    storedSettings.promptMigrationVersion = settings.promptMigrationVersion;
    context.extensionSettings[MODULE_NAME] = settings;
    context.saveSettingsDebounced();
}

function updatePromptInjection() {
    if (typeof context.setExtensionPrompt !== 'function') return;
    const prompt = settings.promptEnabled ? buildPrompt() : '';
    const position = Number(settings.promptPosition);
    const depth = Math.max(0, Math.min(10000, Number(settings.promptDepth) || 0));
    const role = Math.max(0, Math.min(2, Number(settings.promptRole) || 0));
    context.setExtensionPrompt(PROMPT_KEY, prompt, position, depth, false, role);
}

globalThis.tavoVoicePromptInterceptor = function (chat) {
    if (!Array.isArray(chat)) return chat;
    // Some integrations pass a shallow copy of the array, with live message objects.
    const outbound = chat === currentChat() ? chat.slice() : chat;
    for (let i = 0; i < outbound.length; i++) {
        if (!outbound[i] || outbound[i].is_user || outbound[i].is_system) continue;
        outbound[i] = { ...outbound[i] };
        stripReadingBlocksFromMessage(outbound[i]);
    }
    return outbound;
};

async function loadSettingsPanel() {
    if (document.getElementById('tavo_voice_settings')) {
        settingsPanel = document.getElementById('tavo_voice_settings');
        return;
    }
    const html = await context.renderExtensionTemplateAsync('third-party/tavo-sillytavern-voice', 'settings');
    const holder = document.createElement('div');
    holder.innerHTML = html;
    settingsPanel = holder.firstElementChild;
    if (!settingsPanel) throw new Error('Could not render Tavo Voice Player settings.');
    document.getElementById('extensions_settings')?.append(settingsPanel);
    const versionTag = settingsPanel.querySelector('[data-plugin-version]');
    if (versionTag) versionTag.textContent = 'v' + VERSION;
    populateVoiceOptions();
    bindSettingsPanel();
    syncSettingsPanel();
}

function populateVoiceOptions() {
    for (const select of settingsPanel.querySelectorAll('select[data-voice-picker]')) {
        const selected = String(getPath(settings, select.dataset.setting) || '');
        for (const [name, id] of VOICE_PRESETS) {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = name;
            select.append(option);
        }
        if (selected && !VOICE_PRESETS.some(([, id]) => id === selected)) {
            const option = document.createElement('option');
            option.value = selected;
            option.textContent = '自定义音色（名称未收录）';
            select.append(option);
        }
    }
}

function bindSettingsPanel() {
    for (const input of settingsPanel.querySelectorAll('[data-setting]')) {
        const path = input.dataset.setting;
        const update = () => {
            const value = input.type === 'checkbox'
                ? input.checked
                : (input.type === 'number' || input.type === 'range' ? Number(input.value) : input.value);
            setPath(settings, path, value);
            globalThis.SillyTavern.getContext().extensionSettings[MODULE_NAME] = settings;
            if (path === 'contextHideStructure') {
                const last = currentChat().findLastIndex(m => m && !m.is_user && !m.is_system);
                if (last >= 0 && !globalThis.SillyTavern.getContext().streamingProcessor && !pendingStream) {
                    void prepareReply(last).catch(console.warn);
                }
            }
            if (input.type === 'range') updateRangeOutput(path, input.value);
            if (path === 'playbackMode') {
                for (const player of document.querySelectorAll('.tavo-st-player[data-state="idle"]')) {
                    player.querySelector('.tavo-st-detail').textContent = playbackModeLabel();
                }
            }
            context.saveSettingsDebounced();
            updatePromptInjection();
            updateDepthVisibility();
        };
        input.addEventListener(input.type === 'range' ? 'input' : 'change', update);
    }

    settingsPanel.addEventListener('click', async event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (!action) return;
        event.preventDefault();
        if (action === 'reset-prompt') {
            settings.prompt = promptDefaults.prompt;
            syncSettingsPanel();
            context.saveSettingsDebounced();
            updatePromptInjection();
        }
        if (action === 'clear-cache') {
            await clearAudioCache();
            setSettingsStatus('音频缓存已清空');
        }
    });
}

function syncSettingsPanel() {
    if (!settingsPanel) return;
    for (const input of settingsPanel.querySelectorAll('[data-setting]')) {
        const value = getPath(settings, input.dataset.setting);
        if (input.type === 'checkbox') input.checked = Boolean(value);
        else if (value !== undefined && value !== null) input.value = String(value);
        if (input.type === 'range') updateRangeOutput(input.dataset.setting, input.value);
    }
    updateDepthVisibility();
}

function updateRangeOutput(path, value) {
    const output = settingsPanel?.querySelector('[data-output="' + path + '"]');
    if (output) output.textContent = Number(value).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function updateDepthVisibility() {
    const depth = settingsPanel?.querySelector('[data-show-depth]');
    if (depth) depth.hidden = Number(settings.promptPosition) !== 1;
}

function setSettingsStatus(message) {
    const status = settingsPanel?.querySelector('.tavo-st-settings-status');
    if (!status) return;
    status.textContent = message;
    clearTimeout(status._clearTimer);
    status._clearTimer = setTimeout(() => { status.textContent = ''; }, 3500);
}

function notifyError(message) {
    if (globalThis.toastr?.error) globalThis.toastr.error(message, 'Tavo Voice Player');
    else console.error('Tavo Voice Player:', message);
}

function getMessageElement(messageId) {
    const target = String(messageId);
    return Array.from(document.querySelectorAll('#chat .mes[mesid]'))
        .find(element => element.getAttribute('mesid') === target) || null;
}

function playbackModeLabel() {
    return { narrator: '仅旁白', dialogue: '仅角色对话' }[settings.playbackMode] || '旁白 + 对话';
}

const playerViews = new WeakMap();

function createPlayer() {
    const root = document.createElement('div');
    root.className = 'tavo-st-player';
    root.dataset.state = 'idle';
    root.innerHTML = [
        '<button class="tavo-st-play" type="button" data-action="play" data-icon="play" title="播放语音" aria-label="播放语音"></button>',
        '<div class="tavo-st-body">',
        '<div class="tavo-st-head"><span class="tavo-st-title">语音朗读</span><span class="tavo-st-time">0:00 / 0:00</span></div>',
        '<div class="tavo-st-scrubber"><div class="tavo-st-rail" aria-hidden="true">',
        '<div class="tavo-st-fill"></div><div class="tavo-st-position"></div></div>',
        '<input class="tavo-st-progress" type="range" min="0" max="100" step="0.1" value="0" aria-label="拖动调整整段回复的播放进度" disabled></div>',
        '<div class="tavo-st-foot"><span class="tavo-st-detail"></span><span class="tavo-st-ready"></span></div>',
        '</div>',
        '<button class="tavo-st-more" type="button" data-action="menu" title="更多语音操作" aria-label="更多语音操作" aria-expanded="false"></button>',
        '<div class="tavo-st-menu" hidden>',
        '<button type="button" data-action="stop">停止</button>',
        '<button type="button" data-action="regenerate">重新生成</button>',
        '<button type="button" data-action="clear-cache">清空音频缓存</button>',
        '</div>'
    ].join('');
    root.querySelector('.tavo-st-detail').textContent = playbackModeLabel();
    const track = root.querySelector('.tavo-st-progress');
    playerViews.set(root, {
        track,
        fill: root.querySelector('.tavo-st-fill'),
        thumb: root.querySelector('.tavo-st-position'),
        clock: root.querySelector('.tavo-st-time')
    });
    track.addEventListener('pointerdown', () => { root.dataset.seeking = 'true'; });
    track.addEventListener('input', () => previewTimeline(root));
    track.addEventListener('pointerup', () => {
        setTimeout(() => { delete root.dataset.seeking; }, 0);
    });
    track.addEventListener('pointercancel', () => {
        setTimeout(() => {
            delete root.dataset.seeking;
            if (activeSession?.player === root) updateAudioProgress(activeSession);
        }, 0);
    });
    track.addEventListener('change', () => {
        delete root.dataset.seeking;
        seekPlayback(root);
    });
    return root;
}

function refreshMessagePlayer(messageId, element = getMessageElement(messageId)) {
    const index = Number(messageId);
    const message = currentChat()?.[index];
    if (!message || !element || message.is_user || message.is_system || element.getAttribute('is_user') === 'true') return;
    const block = element.querySelector('.mes_block');
    if (!block) return;

    const signature = String(message.swipe_id ?? 0) + ':' + getActiveReplyText(message);
    let player = element.querySelector('.tavo-st-player');
    if (!playerViews.has(player)) {
        player?.remove();
        player = createPlayer();
    }
    if (player.parentElement !== block) block.append(player);
    const view = playerViews.get(player);
    if (view.signature && view.signature !== signature &&
        activeSession?.messageId === index) stopSession('切换了回复');
    view.signature = signature;
    player.dataset.messageId = String(index);
}

function refreshAllPlayers() {
    for (const element of document.querySelectorAll('#chat .mes[mesid]')) {
        refreshMessagePlayer(element.getAttribute('mesid'), element);
    }
}

function setLabel(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

function updatePlayer(player, state, detail, ready, total, title = '语音朗读') {
    if (!player?.isConnected) return;
    if (player.dataset.state !== state) {
        player.dataset.state = state;
        const button = player.querySelector('.tavo-st-play');
        const running = state !== 'idle' && state !== 'paused';
        button.dataset.icon = running ? 'pause' : 'play';
        button.title = running ? '暂停' : (state === 'paused' ? '继续播放' : '播放语音');
        button.setAttribute('aria-label', button.title);
        player.querySelector('.tavo-st-progress').disabled = state === 'idle';
    }
    setLabel(player.querySelector('.tavo-st-title'), title);
    setLabel(player.querySelector('.tavo-st-detail'), detail || playbackModeLabel());
    updateReadyCount(player, ready, total);
}

function updateReadyCount(player, ready, total) {
    setLabel(player.querySelector('.tavo-st-ready'), total ? '已就绪 ' + ready + '/' + total : '');
}

function renderSession(session) {
    updatePlayer(session.player, session.paused ? 'paused' : session.phase,
        session.paused ? '已暂停 · 点击继续' : session.segmentLabel,
        session.readyCount, session.total, session.paused ? '语音朗读' : session.title);
}

function setSessionPhase(session, phase, title) {
    if (activeSession !== session || session.signal.aborted) return;
    clearTimeout(session.loadingTimer);
    session.phase = phase;
    session.title = title;
    renderSession(session);
}

function showBufferingIfSlow(session) {
    // Don't flash a loading title between two clips already in memory.
    clearTimeout(session.loadingTimer);
    session.loadingTimer = setTimeout(() => {
        setSessionPhase(session, 'loading', '正在衔接下一段');
    }, 150);
}

function unlockAudio() {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
        audioContext ||= new AudioContextClass();
        if (audioContext.state === 'suspended') void audioContext.resume();
        const buffer = audioContext.createBuffer(1, 1, 22050);
        const source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContext.destination);
        source.start();
    } catch (error) {
        console.debug('Tavo Voice Player: audio unlock failed', error);
    }
}

function cacheMaterial(segment) {
    return JSON.stringify({
        baseUrl: settings.baseUrl.replace(/\/+$/, ''),
        model: settings.model,
        text: segment.text,
        voice: segment.voice,
        speed: segment.speed,
        emotion: segment.emotion,
        audioFormat: settings.audioFormat,
        sampleRate: settings.sampleRate,
        languageBoost: settings.languageBoost
    });
}

async function hashText(value) {
    if (globalThis.crypto?.subtle && globalThis.TextEncoder) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    }
    return shortHash(value);
}

function shortHash(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index++) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }
    return (hash >>> 0).toString(16);
}

function openCacheDatabase() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    if (openCacheDatabase.promise) return openCacheDatabase.promise;
    openCacheDatabase.promise = new Promise(resolve => {
        const request = indexedDB.open('tavo-voice-player-cache', 2);
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains('audio')) request.result.createObjectStore('audio');
            if (!request.result.objectStoreNames.contains('readings')) request.result.createObjectStore('readings');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = request.onblocked = () => resolve(null);
    });
    return openCacheDatabase.promise;
}

async function readAudioCache(key) {
    if (memoryAudioCache.has(key)) return memoryAudioCache.get(key);
    const db = await openCacheDatabase();
    if (!db) return null;
    return new Promise(resolve => {
        const request = db.transaction('audio', 'readonly').objectStore('audio').get(key);
        request.onsuccess = () => {
            const value = request.result instanceof Blob ? request.result : null;
            if (value) memoryAudioCache.set(key, value);
            resolve(value);
        };
        request.onerror = () => resolve(null);
    });
}

function readAudioCacheQuickly(key, signal, timeout = 300) {
    return new Promise(resolve => {
        let settled = false;
        const timer = setTimeout(() => finish(null), timeout);
        const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        };
        const finish = value => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(value);
        };
        const onAbort = () => finish(null);
        signal?.addEventListener('abort', onAbort, { once: true });
        readAudioCache(key).then(finish, () => finish(null));
    });
}

async function writeAudioCache(key, blob) {
    memoryAudioCache.set(key, blob);
    const db = await openCacheDatabase();
    if (!db) return;
    await new Promise(resolve => {
        const transaction = db.transaction('audio', 'readwrite');
        transaction.objectStore('audio').put(blob, key);
        transaction.oncomplete = transaction.onerror = transaction.onabort = () => resolve();
    });
}

async function storeGeneratedAudio(key, blob) {
    const operation = writeAudioCache(key, blob);
    activeCacheWrites.add(operation);
    try {
        await operation;
    } finally {
        activeCacheWrites.delete(operation);
    }
}

async function clearAudioCache() {
    if (activeSession) stopSession('正在清空音频缓存');
    await Promise.allSettled(Array.from(activeCacheWrites));
    memoryAudioCache.clear();
    const db = await openCacheDatabase();
    if (!db) return;
    await new Promise(resolve => {
        const transaction = db.transaction('audio', 'readwrite');
        transaction.objectStore('audio').clear();
        transaction.oncomplete = transaction.onerror = transaction.onabort = () => resolve();
    });
}

function currentChat() {
    return globalThis.SillyTavern.getContext().chat;
}

function currentChatCacheId() {
    const current = globalThis.SillyTavern.getContext();
    return String(current.getCurrentChatId?.() ?? current.chatId ?? current.chatMetadata?.chat_id ?? current.name ?? 'current-chat');
}

async function readingCacheKey(messageIndex, swipeIndex, cleanText) {
    return [currentChatCacheId(), Number(messageIndex), Number(swipeIndex), await hashText(String(cleanText ?? ''))].join('|');
}

function readingMemoryKey(messageIndex, swipeIndex, cleanText) {
    return JSON.stringify([currentChatCacheId(), Number(messageIndex), Number(swipeIndex), String(cleanText ?? '')]);
}

async function saveReadingCache(messageIndex, swipeIndex, cleanText, rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    const value = { rows, text: String(cleanText ?? ''), savedAt: Date.now() };
    memoryReadingCache.set(readingMemoryKey(messageIndex, swipeIndex, cleanText), value);
    const key = await readingCacheKey(messageIndex, swipeIndex, cleanText);
    const db = await openCacheDatabase();
    if (!db) return;
    return new Promise(resolve => {
        const transaction = db.transaction('readings', 'readwrite');
        transaction.objectStore('readings').put(value, key);
        transaction.oncomplete = transaction.onerror = transaction.onabort = () => resolve();
    });
}

async function loadReadingCache(messageIndex, swipeIndex, cleanText) {
    const memoryKey = readingMemoryKey(messageIndex, swipeIndex, cleanText);
    const memoryValue = memoryReadingCache.get(memoryKey);
    if (memoryValue) return memoryValue;
    const key = await readingCacheKey(messageIndex, swipeIndex, cleanText);
    const db = await openCacheDatabase();
    if (!db) return null;
    return new Promise(resolve => {
        const transaction = db.transaction('readings', 'readonly');
        const request = transaction.objectStore('readings').get(key);
        request.onsuccess = () => {
            const value = request.result;
            if (value?.rows && Array.isArray(value.rows)) {
                memoryReadingCache.set(memoryKey, value);
            }
            resolve(value?.rows && Array.isArray(value.rows) ? value : null);
        };
        request.onerror = () => resolve(null);
    });
}

// Keep the rows with their own swipe. Status cards can change after generation.
function readingId(text) {
    return shortHash(sanitizeReadableText(text).replace(/\s/g, ''));
}

// TauriTavern sends cumulative text before AI_OUTPUT regex and sentence trimming.
// Keep just the latest string, scoped to this message and this particular swipe.
let pendingStream = null;
const awaitingRender = new WeakMap();
function captureStream(text) {
    const { chat, streamingProcessor: stream } = globalThis.SillyTavern.getContext();
    const index = stream?.messageId ?? chat.length - 1;
    const message = chat[index];
    if (typeof text !== 'string' || !message || message.is_user || message.is_system || stream?.type === 'impersonate') return;
    pendingStream = { message, swipe: Number(message.swipe_id) || 0, text };
}

function savedRows(message, index, swipe, clean) {
    const id = readingId(clean);
    for (const extra of [message.extra, message.swipe_info?.[swipe]?.extra]) {
        const data = extra?.[MODULE_NAME];
        if (data?.swipe === swipe && data.id === id && data.rows?.length) return data.rows;
    }
    return memoryReadingCache.get(readingMemoryKey(index, swipe, clean))?.rows;
}

function findReading(message, index, rawText, streamText) {
    const reading = extractReading(rawText);
    // Only the just-finished stream for this exact message and swipe may override
    // an inline block. A later edit in the editor always takes precedence.
    if (streamText && streamText !== rawText && /MINIMAX_TTS/i.test(streamText)) {
        const original = extractReading(streamText);
        if (original.rows && (!reading.rows || original.rows.length > reading.rows.length)) {
            return { ...reading, rows: original.rows, payload: original.payload, recovered: true };
        }
    }
    if (reading.rows) return reading;
    const swipe = Number(message.swipe_id) || 0;
    const extra = message.extra;
    const candidates = [extra?.provider_replay?.text, message.swipes?.[swipe],
        message.swipe_info?.[swipe]?.extra?.provider_replay?.text, extra?.display_text];
    for (const text of candidates) {
        if (!text || text === rawText || typeof text !== 'string' || !/MINIMAX_TTS/i.test(text)) continue;
        const source = extractReading(text);
        if (!source.rows) continue;
        if (readingId(source.clean) !== readingId(reading.clean)) continue;
        return { ...reading, rows: source.rows, payload: source.payload };
    }
    reading.rows = savedRows(message, index, swipe, reading.clean);
    return reading;
}

function withVisibleBlock(text, reading) {
    if (!reading.rows) return showReadingBlocks(text);
    const visible = showReadingBlocks(text);
    if (!reading.recovered && /\[\[MINIMAX_TTS\]\][\s\S]*?\[\[\/MINIMAX_TTS\]\]/i.test(visible) && extractReading(visible).rows) return visible;
    const json = reading.payload || JSON.stringify(reading.rows);
    return extractReading(text).clean + '\n[[MINIMAX_TTS]]\n' + json + '\n[[/MINIMAX_TTS]]';
}

async function prepareReply(index, streamText) {
    const message = currentChat()?.[index];
    if (!message || message.is_user || message.is_system || typeof message.mes !== 'string') return;
    const active = Number(message.swipe_id) || 0;
    const original = message.mes;
    const hide = settings.contextHideStructure;
    let changed = false;
    let savedNewRows = false;
    const update = (text, swipe) => {
        const reading = swipe === active ? findReading(message, index, text, streamText) : extractReading(text);
        if (!reading.rows && !reading.hasStructureBlock) return text;
        if (reading.rows) {
            const data = { id: readingId(reading.clean), swipe, rows: reading.rows };
            if (swipe === active) {
                savedNewRows = message.extra?.[MODULE_NAME]?.rows !== reading.rows;
                (message.extra ??= {})[MODULE_NAME] = data;
            }
            const info = message.swipe_info?.[swipe];
            if (info) (info.extra ??= {})[MODULE_NAME] = data;
            void saveReadingCache(index, swipe, reading.clean, reading.rows).catch(console.warn);
        }
        const next = hide ? reading.clean : withVisibleBlock(text, reading);
        for (const extra of [swipe === active && message.extra, message.swipe_info?.[swipe]?.extra]) {
            const display = extra?.display_text;
            if (typeof display !== 'string') continue;
            const visible = hide ? extractReading(display).clean : withVisibleBlock(display, reading);
            if (display !== visible) {
                extra.display_text = visible;
                changed = true;
            }
        }
        if (next !== text) changed = true;
        return next;
    };
    message.mes = update(original, active);
    if (Array.isArray(message.swipes)) {
        if (message.mes !== original || /MINIMAX_TTS/i.test(message.mes) ||
            (hide && /MINIMAX_TTS/i.test(message.swipes[active]) && readingId(message.swipes[active]) === readingId(original))) {
            if (message.swipes[active] !== message.mes) changed = true;
            message.swipes[active] = message.mes;
        }
        if (hide) message.swipes.forEach((text, swipe) => {
            if (swipe !== active && typeof text === 'string' && /MINIMAX_TTS/i.test(text)) message.swipes[swipe] = update(text, swipe);
        });
    }
    if (changed) {
        if (getMessageElement(index)) context.updateMessageBlock?.(index, message);
        refreshMessagePlayer(index);
    }
    if (changed || savedNewRows) await context.saveChat?.();
}

async function resolveReading(message, index, text) {
    const reading = findReading(message, index, text);
    if (reading.rows) return reading;
    const swipe = Number(message.swipe_id) || 0;
    const stored = await loadReadingCache(index, swipe, reading.clean).catch(() => null);
    if (stored?.rows?.length) reading.rows = stored.rows;
    return reading;
}

function eventMessageIndex(value) {
    if (Number.isInteger(value)) return value;
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
    if (value && typeof value === 'object') {
        for (const key of ['messageId', 'mesId', 'index', 'id']) {
            const candidate = Number(value[key]);
            if (Number.isInteger(candidate)) return candidate;
        }
        if (value.message) return eventMessageIndex(value.message);
    }
    return null;
}

function hexToBytes(value) {
    const hex = String(value || '').replace(/^0x/i, '').replace(/\s+/g, '');
    if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
    const bytes = new Uint8Array(hex.length / 2);
    for (let index = 0; index < bytes.length; index++) {
        bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes;
}

function decodeAudioString(value, format) {
    const text = String(value || '').trim();
    const hex = hexToBytes(text);
    if (hex) return new Blob([hex], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' });
    const base64 = text.replace(/^data:audio\/[^;]+;base64,/i, '');
    try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return new Blob([bytes], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' });
    } catch {
        return null;
    }
}

function isRateLimited(detail) {
    return /rate[ _-]?limit|too many requests|(?:status_code|code|error)["'\s:=]+1002\b/i.test(detail);
}

function speechRateError(response) {
    const retry = response.headers.get('retry-after');
    const delay = Number.isFinite(Number(retry)) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    return Object.assign(new Error('语音接口限速'), { retryAfter: Math.max(0, delay || 0) });
}

async function responseToAudioBlob(response) {
    const contentType = response.headers.get('content-type') || '';
    const format = settings.audioFormat;
    if (/json|text\//i.test(contentType)) {
        const body = await response.text();
        if (isRateLimited(body.slice(0, 1000))) throw speechRateError(response);
        let payload = body;
        try {
            const parsed = JSON.parse(body);
            payload = parsed.audio_hex || parsed.audio || parsed.data || parsed.result || parsed.content || body;
            if (Array.isArray(payload)) return new Blob([new Uint8Array(payload)], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' });
            if (payload && typeof payload === 'object') payload = payload.hex || payload.audio || payload.data || '';
        } catch {}
        const blob = decodeAudioString(payload, format);
        if (blob && blob.size > 100) return blob;
        throw new Error('接口返回的音频不是可识别的 WAV/MP3、十六进制或 Base64 数据');
    }
    const blob = await response.blob();
    if (blob.size < 100) throw new Error('接口返回的音频为空');
    // Avoid decoding an entire binary audio file as text before starting playback.
    const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if ((header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46) ||
        (header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33) || header[0] === 0xff) return blob;
    const possibleHex = new TextDecoder().decode(await blob.arrayBuffer()).trim();
    const decodedHex = hexToBytes(possibleHex);
    if (decodedHex?.byteLength > 100) {
        return new Blob([decodedHex], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' });
    }
    return blob;
}

// All lanes share one cooldown. Space out the requests that wake up together.
let nextSpeechRequest = 0;
let rateLimitedUntil = 0;
let slowRequestsUntil = 0;
async function requestAudio(segment, signal) {
    for (let attempt = 0; ; attempt++) {
        while (nextSpeechRequest > Date.now()) {
            if (rateLimitedUntil > Date.now() && activeSession?.signal === signal && !activeSession.audioStarted) {
                setSessionPhase(activeSession, 'loading', '语音限速，等待重试');
            }
            await waitMs(nextSpeechRequest - Date.now(), signal);
        }
        signal.throwIfAborted();
        // After an RPM error avoid another five-request burst when cooldown expires.
        const now = Date.now();
        nextSpeechRequest = now + (now < slowRequestsUntil ? 2200 : 200);
        try {
            return await fetchSpeech(segment, signal);
        } catch (error) {
            if (error.retryAfter === undefined) throw error;
            const delay = error.retryAfter || [5000, 15000, 40000, 60000][attempt];
            rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + delay);
            slowRequestsUntil = rateLimitedUntil + 60000;
            nextSpeechRequest = Math.max(nextSpeechRequest, rateLimitedUntil);
            if (attempt >= 3) throw new Error('语音接口每分钟请求次数已达上限，请稍后再试');
        }
    }
}

async function fetchSpeech(segment, signal) {
    const baseUrl = String(settings.baseUrl || '').trim().replace(/\/+$/, '');
    const response = await fetch(baseUrl + '/audio/speech', {
        method: 'POST',
        headers: {
            Authorization: 'Bearer ' + String(settings.apiKey || '').trim(),
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(makeAudioRequestBody(settings, segment)),
        signal
    });
    if (!response.ok) {
        const detail = (await response.text()).slice(0, 1000);
        if (response.status === 429 || isRateLimited(detail)) throw speechRateError(response);
        throw new Error(response.status + ' ' + (detail || response.statusText));
    }
    return responseToAudioBlob(response);
}

function waitForResume(session) {
    if (session.signal.aborted) return Promise.reject(session.signal.reason);
    if (!session.paused) return Promise.resolve();
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = callback => {
            if (settled) return;
            settled = true;
            session.signal.removeEventListener('abort', onAbort);
            session.resumeWaiters = session.resumeWaiters.filter(waiter => waiter !== onResume);
            callback();
        };
        const onResume = () => finish(resolve);
        const onAbort = () => finish(() => reject(new DOMException('Stopped', 'AbortError')));
        session.resumeWaiters.push(onResume);
        session.signal.addEventListener('abort', onAbort, { once: true });
    });
}

function waitMs(milliseconds, signal) {
    return new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new DOMException('Stopped', 'AbortError'));
        const cleanup = () => signal.removeEventListener('abort', onAbort);
        const timer = setTimeout(() => {
            cleanup();
            resolve();
        }, milliseconds);
        const onAbort = () => {
            clearTimeout(timer);
            cleanup();
            reject(new DOMException('Stopped', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
    });
}

function pausePosition(session) {
    return session.pauseStart == null ? session.pauseElapsed
        : session.pauseElapsed + (performance.now() - session.pauseStart) / 1000;
}

async function playPauseSegment(session, seconds) {
    const duration = Math.max(0, Number(seconds) || 0);
    while (session.pauseElapsed < duration) {
        await waitForResume(session);
        session.pauseStart ??= performance.now();
        startProgressFrames(session);
        await waitMs(Math.min(100, (duration - session.pauseElapsed) * 1000), session.signal);
        session.pauseElapsed = pausePosition(session);
        session.pauseStart = null;
    }
    session.pauseElapsed = duration;
}

async function playBlob(session, blob, startOffset, playing) {
    await waitForResume(session);
    if (session.signal.aborted) throw session.signal.reason ?? new DOMException('Stopped', 'AbortError');
    const url = URL.createObjectURL(blob);
    session.urls.add(url);
    const audio = session.audio;
    const onLateMetadata = () => {
        const duration = Number(audio.duration);
        if (Number.isFinite(duration) && duration > 0 && startOffset > 0 && audio.currentTime < 0.05) {
            audio.currentTime = toAudioTime(startOffset, sessionTimeline(session).durations[session.currentIndex], duration);
        }
        updateAudioProgress(session);
    };
    audio.addEventListener('loadedmetadata', onLateMetadata, { once: true });
    const cleanupUrl = () => {
        session.urls.delete(url);
        URL.revokeObjectURL(url);
    };
    try {
        audio.src = url;
        audio.load();
        // Normal playback does not need duration information. Only seeking does.
        if (startOffset > 0) await waitForAudioMetadata(audio, session.signal);
        session.loadedSegmentIndex = session.currentIndex;
        updateAudioProgress(session);
        await waitForResume(session);
        if (session.signal.aborted) throw session.signal.reason ?? new DOMException('Stopped', 'AbortError');
        await new Promise((resolve, reject) => {
            let settled = false;
            const onEnded = () => finish();
            // WebViews can report 'playing' while the device is still buffering.
            // Start the audio immediately, then open prefetch once its clock moves.
            const initialTime = audio.currentTime;
            const onProgress = () => {
                if (audio.paused || audio.seeking || audio.currentTime <= initialTime) return;
                audio.removeEventListener('timeupdate', onProgress);
                playing();
            };
            const onError = () => finish(new Error('浏览器无法播放该音频格式'));
            const onAbort = () => finish(session.signal.reason ?? new DOMException('Stopped', 'AbortError'));
            const cleanup = () => {
                audio.removeEventListener('ended', onEnded);
                audio.removeEventListener('timeupdate', onProgress);
                audio.removeEventListener('error', onError);
                session.signal.removeEventListener('abort', onAbort);
            };
            const finish = error => {
                if (settled) return;
                settled = true;
                cleanup();
                if (error) {
                    audio.pause();
                    reject(error);
                } else resolve();
            };
            audio.addEventListener('ended', onEnded, { once: true });
            audio.addEventListener('timeupdate', onProgress);
            audio.addEventListener('error', onError, { once: true });
            session.signal.addEventListener('abort', onAbort, { once: true });
            session.audioStarted = true;
            renderSession(session);
            playSessionAudio(session, error => {
                if (activeSession === session) finish(error);
            });
        });
    } finally {
        audio.removeEventListener('loadedmetadata', onLateMetadata);
        cleanupUrl();
    }
}

function waitForAudioMetadata(audio, signal, timeout = 1200) {
    if (audio.readyState >= 1) return Promise.resolve(true);
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => finish(false), timeout);
        const cleanup = () => {
            clearTimeout(timer);
            audio.removeEventListener('loadedmetadata', onLoaded);
            audio.removeEventListener('error', onError);
            signal.removeEventListener('abort', onAbort);
        };
        const finish = value => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(value);
        };
        const onLoaded = () => finish(true);
        const onError = () => finish(false);
        const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(signal.reason ?? new DOMException('Stopped', 'AbortError'));
        };
        audio.addEventListener('loadedmetadata', onLoaded, { once: true });
        audio.addEventListener('error', onError, { once: true });
        signal.addEventListener('abort', onAbort, { once: true });
    });
}

function setProgressDisplay(player, progress, current, total) {
    const view = playerViews.get(player);
    if (view.progress !== progress) {
        view.progress = progress;
        view.fill.style.transform = 'scaleX(' + progress / 100 + ')';
        view.thumb.style.transform = 'translateX(' + progress + '%)';
        const step = Math.round(progress * 10) / 10;
        if (view.track.valueAsNumber !== step) view.track.valueAsNumber = step;
    }
    const second = Math.floor(current);
    if (view.second === second && view.total === total) return;
    view.second = second;
    view.total = total;
    const time = formatTime(current) + ' / ' + formatTime(total);
    setLabel(view.clock, time);
    view.track.setAttribute('aria-valuetext', time);
}

function sessionTimeline(session) {
    // Freeze duration weights when playback starts. As later requests finish, the
    // total length and percentage must not shift underneath the user's thumb.
    if (!session.timeline) session.timeline = buildTimeline(session.segments, [], session.settings);
    return session.timeline;
}

function isPlayerVisible(player) {
    if (!player?.isConnected || player.getClientRects().length === 0) return false;
    for (let node = player; node && node !== document.body; node = node.parentElement) {
        if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.contentVisibility === 'hidden') return false;
    }
    return true;
}

function watchPlayer(session) {
    // Only observe the route to the chat. Progress changes are below the player.
    const observer = new MutationObserver(() => {
        if (activeSession === session && !isPlayerVisible(session.player)) stopSession('已离开聊天');
    });
    for (let node = session.player; node; node = node.parentElement) {
        observer.observe(node, {
            childList: node !== session.player,
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
        });
    }
    // Scrolling past the message can suspend drawing without pausing speech.
    const viewport = new IntersectionObserver(([entry]) => {
        if (activeSession !== session) return;
        session.offscreen = !entry.isIntersecting;
        if (session.offscreen) {
            cancelProgressFrame(session);
        } else {
            updateAudioProgress(session);
            if (session.animating) startProgressFrames(session);
        }
    });
    viewport.observe(session.player);
    return () => {
        observer.disconnect();
        viewport.disconnect();
    };
}

function cancelProgressFrame(session) {
    if (session.frame != null) cancelAnimationFrame(session.frame);
    session.frame = null;
}

function stopProgressFrames(session) {
    session.animating = false;
    cancelProgressFrame(session);
}

function startProgressFrames(session) {
    if (session.frame != null || session.paused || session.signal.aborted || activeSession !== session) return;
    session.animating = true;
    if (session.offscreen) return;
    const tick = () => {
        session.frame = null;
        if (session.paused || session.signal.aborted || activeSession !== session) return;
        updateAudioProgress(session);
        session.frame = requestAnimationFrame(tick);
    };
    session.frame = requestAnimationFrame(tick);
}

function toAudioTime(offset, timelineDuration, audioDuration) {
    return Math.min(offset / timelineDuration * audioDuration, Math.max(0, audioDuration - 0.05));
}

function updateAudioProgress(session) {
    const audio = session.audio;
    const player = session.player;
    if (activeSession !== session || session.signal.aborted) return;
    if (session.paused || player.dataset.seeking === 'true') return;
    const timeline = sessionTimeline(session);
    let offset = session.segmentOffset;
    if (session.segments[session.currentIndex]?.type === 'pause') {
        offset = pausePosition(session);
    } else if (session.loadedSegmentIndex === session.currentIndex && audio.duration > 0) {
        offset = audio.currentTime / audio.duration * timeline.durations[session.currentIndex];
    }
    const position = timelinePosition(timeline, session.currentIndex, offset);
    setProgressDisplay(player, position.progress, position.current, position.total);
}

function previewTimeline(player) {
    const session = activeSession;
    if (!session || session.player !== player) return;
    const track = player.querySelector('.tavo-st-progress');
    const timeline = sessionTimeline(session);
    const position = timelineTarget(timeline, Number(track.value));
    setProgressDisplay(player, Number(track.value), position.current, position.total);
}

function seekPlayback(player) {
    const session = activeSession;
    if (!session || session.player !== player || session.signal.aborted) return;
    const track = player.querySelector('.tavo-st-progress');
    const timeline = sessionTimeline(session);
    const progress = Number(track.value);
    const target = timelineTarget(timeline, progress);
    const segment = session.segments[target.index];
    stopProgressFrames(session);
    setProgressDisplay(player, progress, target.current, target.total);
    setSessionPhase(session, 'loading', '正在跳转播放位置');
    if (target.index === session.currentIndex && session.audioStarted && session.loadedSegmentIndex === target.index &&
        segment?.type !== 'pause' && !session.audio.ended &&
        Number.isFinite(session.audio.duration) && session.audio.duration > 0) {
        session.audio.currentTime = toAudioTime(target.offset, timeline.durations[target.index], session.audio.duration);
        if (session.paused) togglePause(session);
        return;
    }
    session.seekTarget = { index: target.index, offset: target.offset, timeline };
    session.controller.abort(new DOMException('Seeking', 'AbortError'));
}

function stopSession(detail = '已停止') {
    const session = activeSession;
    if (!session) return;
    activeSession = null;
    session.releaseAudio();
    session.stopped = true;
    stopProgressFrames(session);
    session.controller.abort();
    session.audio.pause();
    session.audio.removeAttribute('src');
    session.audio.load();
    for (const url of session.urls) URL.revokeObjectURL(url);
    session.urls.clear();
    for (const resume of session.resumeWaiters) resume();
    delete session.player.dataset.seeking;
    setProgressDisplay(session.player, 0, 0, 0);
    updatePlayer(session.player, 'idle', detail, 0, 0);
}

// Request mixing only for the lifetime of this player, where supported.
function allowMixedAudio() {
    try {
        const channel = navigator.audioSession;
        if (channel?.type === 'auto') {
            channel.type = 'ambient';
            return () => {
                try {
                    if (channel.type === 'ambient') channel.type = 'auto';
                } catch { /* The host may have disposed its audio session. */ }
            };
        }
    } catch { /* Some WebViews expose a read-only audio session. */ }
    return () => {};
}

// A system pause doesn't end the clip. Resume its existing URL and time without
// advancing the queue. Limit retries even if the OS immediately pauses us again.
function recoverAudio(session) {
    const { audio } = session;
    if (activeSession !== session || session.signal.aborted || session.paused ||
        !session.audioStarted || !audio.paused || audio.ended || audio.error ||
        session.recoveryTimer != null) return;
    stopProgressFrames(session);
    setSessionPhase(session, 'loading', '朗读中断，正在恢复');
    if (document.hidden) return;
    const now = performance.now();
    if (now - session.lastRecovery > 5000) session.retries = 0;
    if (session.retries >= 2) {
        session.paused = true;
        renderSession(session);
        return;
    }
    const src = audio.src;
    session.recoveryTimer = setTimeout(() => {
        session.recoveryTimer = null;
        if (activeSession !== session || session.signal.aborted || session.paused ||
            document.hidden || audio.src !== src || !audio.paused || audio.ended || audio.error) return;
        session.lastRecovery = performance.now();
        session.retries++;
        playSessionAudio(session, () => recoverAudio(session));
    }, session.retries ? 650 : 160);
}

function cancelRecovery(session) {
    clearTimeout(session.recoveryTimer);
    session.recoveryTimer = null;
}

// A WebView may freeze the media clock without emitting a pause event.
// Only inspect the current local blob, never a download or a scripted pause.
function watchAudioClock(session) {
    const { audio } = session;
    let lastTime, lastIndex, unchanged = 0;
    return setInterval(() => {
        if (activeSession !== session || session.signal.aborted || session.paused ||
            document.hidden || !session.audioStarted || audio.ended || audio.seeking ||
            audio.error || audio.paused || session.player.dataset.seeking) {
            unchanged = 0;
            lastTime = undefined;
            return;
        }
        unchanged = lastIndex === session.currentIndex && audio.currentTime === lastTime ? unchanged + 1 : 0;
        lastTime = audio.currentTime;
        lastIndex = session.currentIndex;
        if (unchanged >= 2) {
            unchanged = 0;
            audio.pause();
            recoverAudio(session);
        }
    }, 850);
}

function playSessionAudio(session, fail) {
    const src = session.audio.src;
    void session.audio.play().catch(error => {
        if (activeSession !== session || session.signal.aborted || session.paused || session.audio.src !== src) return;
        if (error.name === 'AbortError' || error.name === 'NotAllowedError') recoverAudio(session);
        else fail(error);
    });
}

function togglePause(session) {
    cancelRecovery(session);
    session.retries = 0;
    session.paused = !session.paused;
    if (session.paused) {
        stopProgressFrames(session);
        if (session.pauseStart != null) {
            session.pauseElapsed = pausePosition(session);
            session.pauseStart = null;
        }
        session.audio.pause();
        setProgressDisplay(session.player, 0, 0, sessionTimeline(session).total);
        renderSession(session);
    } else {
        if (session.inPauseSegment) {
            session.pauseStart = performance.now();
            startProgressFrames(session);
        }
        renderSession(session);
        updateAudioProgress(session);
        for (const resume of session.resumeWaiters.splice(0)) resume();
        if (session.audioStarted && !session.audio.ended) playSessionAudio(session, error => {
            if (activeSession === session) session.controller.abort(error);
        });
    }
}

async function startPlayback(player, messageId, forceRegenerate = false, startTarget = null) {
    const message = currentChat()?.[Number(messageId)];
    const rawText = getActiveReplyText(message);
    if (!rawText.trim()) {
        notifyError('这条回复没有可朗读的文字');
        return;
    }
    if (!String(settings.apiKey || '').trim()) {
        notifyError('请先在扩展设置中填写 API Key');
        return;
    }
    if (!String(settings.baseUrl || '').trim()) {
        notifyError('请先填写语音 API 地址');
        return;
    }

    unlockAudio();
    if (activeSession?.player === player) {
        // Resuming a paused playback continues from its position.
        if (activeSession.paused) {
            togglePause(activeSession);
            return;
        }
        stopSession();
    } else if (activeSession) {
        stopSession();
    }
    if (!startTarget) setProgressDisplay(player, 0, 0, 0);

    const request = ++playbackRequest;
    const reading = await resolveReading(message, Number(messageId), rawText);
    if (request !== playbackRequest || currentChat()?.[messageId] !== message ||
        getActiveReplyText(message) !== rawText || !isPlayerVisible(player)) return;
    if (reading.hasStructureBlock && !reading.rows) {
        // A damaged structure block must not stop playback: fall back to the visible text.
        console.warn('Tavo Voice Player: reading structure could not be parsed, using plain text fallback');
    }
    const segments = buildAudioSegments(reading, settings);
    if (!segments.length) {
        notifyError('当前播放模式没有可朗读内容');
        return;
    }

    // Pauses occupy time on the scrubber but never count as downloaded clips.
    let audioCount = 0;
    const audioNumbers = segments.map(segment => segment.type === 'audio' ? ++audioCount : audioCount);
    const controller = new AbortController();
    const audio = new Audio();
    audio.preload = 'auto';
    const session = {
        messageId: Number(messageId),
        player,
        audio,
        segments,
        settings,
        startTarget,
        timeline: startTarget?.timeline,
        phase: 'loading',
        title: startTarget ? '正在跳转播放位置' : '正在准备语音',
        segmentLabel: reading.rows ? '按朗读结构' : (reading.hasStructureBlock ? '结构损坏 · 按正文' : '未找到结构 · 按正文'),
        controller,
        signal: controller.signal,
        stopped: false,
        paused: false,
        resumeWaiters: [],
        urls: new Set(),
        readyCount: 0,
        total: audioCount,
        currentIndex: Math.min(startTarget?.index ?? 0, segments.length - 1),
        pauseElapsed: 0,
        segmentOffset: startTarget?.offset ?? 0,
        audioStarted: false,
        retries: 0,
        lastRecovery: 0,
        releaseAudio: allowMixedAudio()
    };
    activeSession = session;
    const clockTimer = watchAudioClock(session);
    const unwatchPlayer = watchPlayer(session);
    const markPlaying = () => {
        if (activeSession !== session || session.signal.aborted || !session.audioStarted || audio.paused || audio.seeking) return;
        if (session.paused) {
            audio.pause();
            return;
        }
        cancelRecovery(session);
        setSessionPhase(session, 'playing', '正在播放 ' + session.kind);
        updateAudioProgress(session);
        startProgressFrames(session);
    };
    audio.addEventListener('playing', markPlaying);
    audio.addEventListener('pause', () => recoverAudio(session));
    audio.addEventListener('seeked', markPlaying);
    audio.addEventListener('waiting', () => {
        if (audio.currentTime > 0 && session.audioStarted && !session.paused && !audio.seeking && !audio.ended) {
            stopProgressFrames(session);
            showBufferingIfSlow(session);
        }
    });
    renderSession(session);

    let seekRestart = null;
    try {
        await playInOrder(
            segments,
            async (segment, index, signal) => {
                if (segment.type === 'pause') return null;
                const key = await hashText(cacheMaterial(segment));
                if (!forceRegenerate) {
                    try {
                        const cached = await readAudioCacheQuickly(key, signal);
                        if (cached) return cached;
                    } catch (error) {
                        console.debug('Tavo Voice Player: cache read failed', error);
                    }
                }
                const generated = await requestAudio(segment, signal);
                // Cache persistence must never delay the in-order playback queue.
                void storeGeneratedAudio(key, generated).catch(error => {
                    console.debug('Tavo Voice Player: cache write failed', error);
                });
                return generated;
            },
            async (blob, segment, index, playing) => {
                if (session.stopped || activeSession !== session) throw new DOMException('Stopped', 'AbortError');
                session.currentIndex = index;
                const offset = session.startTarget?.index === index ? session.startTarget.offset : 0;
                session.startTarget = null;
                session.pauseElapsed = offset;
                session.segmentOffset = offset;
                session.kind = segment.kind === 'narrator' ? '旁白' : '对话';
                session.segmentLabel = (reading.rows ? '结构 · ' + segment.role : '按正文 · ' + session.kind) +
                    (segment.type === 'pause' ? ' · 停顿' : ' ' + audioNumbers[index] + '/' + audioCount);
                await waitForResume(session);
                if (segment.type === 'pause') {
                    setSessionPhase(session, 'playing', '正在播放 ' + session.kind);
                    playing();
                    session.inPauseSegment = true;
                    await playPauseSegment(session, segment.seconds);
                    session.inPauseSegment = false;
                } else {
                    await playBlob(session, blob, offset, playing);
                }
                stopProgressFrames(session);
                session.audioStarted = false;
                updateAudioProgress(session);
                if (index + 1 < segments.length) showBufferingIfSlow(session);
            },
            {
                waitForPlaying: true,
                startIndex: session.currentIndex,
                signal: controller.signal,
                onError: error => controller.abort(error),
                onReady: index => {
                    if (segments[index].type === 'pause' || activeSession !== session || session.signal.aborted) return;
                    updateReadyCount(player, ++session.readyCount, audioCount);
                }
            }
        );
        if (activeSession === session) {
            activeSession = null;
            setProgressDisplay(player, 0, 0, 0);
            updatePlayer(player, 'idle', '播放完成', 0, 0);
        }
    } catch (error) {
        if (activeSession === session) {
            if (session.seekTarget) {
                seekRestart = session.seekTarget;
                activeSession = null;
            } else {
                activeSession = null;
                session.controller.abort();
                const stopped = error?.name === 'AbortError';
                updatePlayer(player, 'idle', stopped ? '已停止' : '播放失败', session.readyCount, audioCount);
                if (!stopped) {
                    const detail = error instanceof TypeError
                        ? '网络请求失败，请检查 API 地址和跨域 CORS 设置'
                        : String(error?.message || error);
                    notifyError(detail);
                }
            }
        }
    } finally {
        stopProgressFrames(session);
        cancelRecovery(session);
        clearInterval(clockTimer);
        if (!session.stopped) session.releaseAudio();
        clearTimeout(session.loadingTimer);
        unwatchPlayer();
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        for (const url of session.urls) URL.revokeObjectURL(url);
        session.urls.clear();
    }
    if (seekRestart) await startPlayback(player, messageId, forceRegenerate, seekRestart);
}

function handlePlayerAction(event) {
    const button = event.target.closest('[data-action]');
    const player = button?.closest('.tavo-st-player');
    if (!button || !player) return;
    const action = button.dataset.action;
    const messageId = player.dataset.messageId;
    event.preventDefault();

    if (action === 'menu') {
        const menu = player.querySelector('.tavo-st-menu');
        menu.hidden = !menu.hidden;
        button.setAttribute('aria-expanded', String(!menu.hidden));
        return;
    }
    if (action === 'play') {
        if (activeSession?.player === player) {
            togglePause(activeSession);
            return;
        }
        void startPlayback(player, messageId);
        return;
    }
    if (action === 'stop') {
        player.querySelector('.tavo-st-menu').hidden = true;
        if (activeSession?.player === player) stopSession();
        return;
    }
    if (action === 'regenerate') {
        player.querySelector('.tavo-st-menu').hidden = true;
        if (activeSession) stopSession();
        void startPlayback(player, messageId, true);
        return;
    }
    if (action === 'clear-cache') {
        player.querySelector('.tavo-st-menu').hidden = true;
        void clearAudioCache().then(() => updatePlayer(player, 'idle', '音频缓存已清空', 0, 0));
    }
}

async function handleSwipe(messageId) {
    pendingStream = null;
    const index = eventMessageIndex(messageId);
    if (index === null) return;
    if (activeSession?.messageId === index) stopSession('切换了回复');
    // A new swipe starts as a placeholder. Only restore completed alternatives.
    const message = currentChat()?.[index];
    const active = Number(message?.swipe_id) || 0;
    if (message?.swipes?.[active] === message?.mes && message?.mes && !globalThis.SillyTavern.getContext().streamingProcessor) {
        try { await prepareReply(index); }
        catch (error) { console.warn('Tavo Voice Player: could not restore swipe', error); }
    }
    setTimeout(() => refreshMessagePlayer(index), 0);
}

async function initialize() {
    await loadPromptDefaults();
    updatePromptInjection();
    try {
        await loadSettingsPanel();
    } catch (error) {
        console.error('Tavo Voice Player: settings panel failed to load', error);
    }
    const eventTypes = context.eventTypes || {};
    if (context.eventSource && eventTypes.CHARACTER_MESSAGE_RENDERED) {
        if (eventTypes.GENERATION_STARTED) context.eventSource.on(eventTypes.GENERATION_STARTED, (_type, _opts, dryRun) => {
            if (!dryRun) pendingStream = null;
        });
        if (eventTypes.STREAM_TOKEN_RECEIVED) context.eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, captureStream);
        const refresh = event => {
            const index = eventMessageIndex(event);
            if (index !== null) refreshMessagePlayer(index);
        };
        context.eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, async event => {
            // Other extensions can rewrite mes/display_text between receipt and final render.
            const index = eventMessageIndex(event);
            if (index === null) return;
            const message = currentChat()?.[index];
            if (message && awaitingRender.get(message) === (message.swipe_id ?? 0)) {
                awaitingRender.delete(message);
                const missing = text => typeof text === 'string' && !text.includes('[[MINIMAX_TTS]]');
                if (!settings.contextHideStructure && (missing(message.mes) || missing(message.extra?.display_text))) {
                    try { await prepareReply(index); }
                    catch (error) { console.warn('Tavo Voice Player: final render failed', error); }
                }
            }
            refreshMessagePlayer(index);
        });
        context.eventSource.on(eventTypes.MESSAGE_SWIPED, handleSwipe);
        if (eventTypes.MESSAGE_RECEIVED) context.eventSource.on(eventTypes.MESSAGE_RECEIVED, async event => {
            const index = eventMessageIndex(event);
            if (index === null) return;
            const message = currentChat()?.[index];
            const stream = pendingStream;
            const matches = stream && stream.message === message && stream.swipe === (Number(message?.swipe_id) || 0);
            if (matches) pendingStream = null;
            if (message && !message.is_user && !message.is_system) awaitingRender.set(message, message.swipe_id ?? 0);
            try { await prepareReply(index, matches ? stream.text : undefined); }
            catch (error) { console.warn('Tavo Voice Player: could not save reply', error); }
            refreshMessagePlayer(index);
        });
        if (eventTypes.MESSAGE_UPDATED) context.eventSource.on(eventTypes.MESSAGE_UPDATED, refresh);
        context.eventSource.on(eventTypes.MESSAGE_DELETED, () => {
            if (activeSession) stopSession('消息已删除');
            setTimeout(refreshAllPlayers, 0);
        });
        context.eventSource.on(eventTypes.CHAT_CHANGED, () => {
            pendingStream = null;
            playbackRequest++;
            if (activeSession) stopSession('切换了聊天');
            updatePromptInjection();
            setTimeout(refreshAllPlayers, 0);
        });
    }
    document.addEventListener('click', handlePlayerAction);

    const stopWhenLeaving = () => {
        playbackRequest++;
        if (activeSession) stopSession('已停止');
    };
    document.addEventListener('visibilitychange', () => {
        // Switching to the music app is not a chat change.
        if (!document.hidden && activeSession) recoverAudio(activeSession);
    });
    window.addEventListener('pagehide', stopWhenLeaving);
    window.addEventListener('beforeunload', stopWhenLeaving);
    window.addEventListener('popstate', stopWhenLeaving);
    if (eventTypes.CHAT_DELETED || eventTypes.GROUP_CHAT_DELETED) {
        const handleChatDeleted = () => {
            if (activeSession) stopSession('聊天已关闭');
            setTimeout(refreshAllPlayers, 0);
        };
        if (eventTypes.CHAT_DELETED) context.eventSource.on(eventTypes.CHAT_DELETED, handleChatDeleted);
        if (eventTypes.GROUP_CHAT_DELETED) context.eventSource.on(eventTypes.GROUP_CHAT_DELETED, handleChatDeleted);
    }

    refreshAllPlayers();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { void initialize(); }, { once: true });
} else {
    void initialize();
}
