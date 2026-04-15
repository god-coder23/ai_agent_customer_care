import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged }
    from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, serverTimestamp, doc, updateDoc, getDoc }
    from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { config } from "./config.js";

// ── CONFIG ──────────────────────────────────────────────────
const firebaseConfig = {
    apiKey: "AIzaSyBU1z-NWFaCV9ch96fVx6VFvTjOropARnU",
    authDomain: "foai-2abef.firebaseapp.com",
    projectId: "foai-2abef",
    storageBucket: "foai-2abef.firebasestorage.app",
    messagingSenderId: "842773829125",
    appId: "1:842773829125:web:2bb936f358579c3f22ee6c",
};

const HF_TOKEN = config.HF_TOKEN;
const HF_URL   = "https://api-inference.huggingface.co/v1/chat/completions";

const SYSTEM_PROMPT = `You are NexTech Assistant, a helpful e-commerce support AI.
Try to solve the user's technical or order questions.
If they ask for a human, try to help them first by yourself.
Connect to human only if they insist twice.`;

const firebaseApp = initializeApp(firebaseConfig);
const auth        = getAuth(firebaseApp);
const db          = getFirestore(firebaseApp);

const el = {
    chatLauncher     : document.getElementById('chat-launcher'),
    chatWindow       : document.getElementById('chat-window'),
    msgList          : document.getElementById('chat-messages'),
    chatForm         : document.getElementById('chat-form'),
    userInput        : document.getElementById('user-input'),
    typingIndicator  : document.getElementById('typing-indicator'),
    handoff          : document.getElementById('handoff-prompt'),
};

let currentUser      = null;
let currentChatId    = null;
let chatHistory      = [];
let sessionUnsub     = null;
let humanUrgeCount   = 0;

// ── WIDGET TOGGLE ───────────────────────────────────────────
if (el.chatLauncher) {
    el.chatLauncher.onclick = () => {
        el.chatWindow.classList.toggle('hidden');
        const isClosed = el.chatWindow.classList.contains('hidden');
        el.chatLauncher.querySelector('.icon-open').classList.toggle('hidden', !isClosed);
        el.chatLauncher.querySelector('.icon-close').classList.toggle('hidden', isClosed);
        if (!isClosed && !currentChatId) resumeOrStartChat();
    };
}

onAuthStateChanged(auth, (user) => {
    if (user) currentUser = user;
    else signInAnonymously(auth).catch(e => console.error(e));
});

async function resumeOrStartChat() {
    const lastId = localStorage.getItem('nextech_chat_id');
    if (lastId) openConversation(lastId); else startNewChat();
}

async function startNewChat() {
    try {
        const newDoc = await addDoc(collection(db, "conversations"), {
            userId: currentUser?.uid || "guest",
            userName: "Customer",
            status: 'ai_active',
            lastMessage: "Session started",
            summary: "",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            history: [{ role: 'assistant', content: "Hi! I'm your NexTech assistant. How can I help you today?" }]
        });
        openConversation(newDoc.id);
    } catch (e) {
        console.error(e);
    }
}

function openConversation(id) {
    if (sessionUnsub) sessionUnsub();
    currentChatId = id;
    localStorage.setItem('nextech_chat_id', id);
    sessionUnsub = onSnapshot(doc(db, "conversations", id), (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        chatHistory = data.history || [];
        renderMessages(chatHistory);
        updateUIForStatus(data.status);
    });
}

function updateUIForStatus(status) {
    if (status === 'waiting' || status === 'agent_active') {
        el.userInput.placeholder = "Agent is joining...";
        el.userInput.disabled = (status === 'waiting');
        if (el.handoff) el.handoff.classList.add('hidden');
    } else {
        el.userInput.placeholder = "Ask about product or order...";
        el.userInput.disabled = false;
    }
}

el.chatForm.onsubmit = async (e) => {
    e.preventDefault();
    const text = el.userInput.value.trim();
    if (!text || !currentChatId) return;

    el.userInput.value = '';
    chatHistory.push({ role: 'user', content: text });
    
    await updateDoc(doc(db, "conversations", currentChatId), {
        history: chatHistory,
        lastMessage: text,
        updatedAt: serverTimestamp()
    });

    const snap = await getDoc(doc(db, "conversations", currentChatId));
    if (snap.data().status === 'ai_active') {
        if (["human", "agent", "person"].some(k => text.toLowerCase().includes(k))) humanUrgeCount++;

        el.typingIndicator.classList.remove('hidden');
        const reply = await queryAI(chatHistory);
        el.typingIndicator.classList.add('hidden');

        chatHistory.push({ role: 'assistant', content: reply });
        
        const aiSentToHuman = String(reply).toLowerCase().includes("connecting you to a human") || humanUrgeCount >= 2;
        
        let updates = {
            history: chatHistory,
            status: aiSentToHuman ? 'waiting' : 'ai_active',
            updatedAt: serverTimestamp()
        };

        if (aiSentToHuman) {
            updates.summary = await generateSummary(chatHistory);
        }

        await updateDoc(doc(db, "conversations", currentChatId), updates);
    }
};

async function queryAI(history) {
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(-10)];
    try {
        const res = await fetch(HF_URL, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${HF_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: "meta-llama/Llama-3.2-3B-Instruct", messages, max_tokens: 250 }),
        });
        const data = await res.json();
        return data?.choices?.[0]?.message?.content || "I'm still here!";
    } catch (e) {
        return "System busy. Try again?";
    }
}

async function generateSummary(history) {
    const histTxt = history.map(m => `${m.role}: ${m.content}`).join("\n");
    const prompt = `Summarize this customer support chat in one short sentence for an agent:\n\n${histTxt}`;
    try {
        const res = await fetch(HF_URL, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${HF_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: "meta-llama/Llama-2-7b-chat-hf", messages: [{role: 'user', content: prompt}], max_tokens: 100 }),
        });
        const data = await res.json();
        return data?.choices?.[0]?.message?.content || "Customer needs help.";
    } catch (e) {
        return "Manual review required.";
    }
}

function renderMessages(history) {
    el.msgList.innerHTML = '';
    history.forEach(msg => {
        const isAI = msg.role === 'assistant';
        const row = document.createElement('div');
        row.className = `msg-row ${isAI ? 'ai-row' : 'user-row'}`;
        row.innerHTML = `<div class="bubble ${isAI ? 'ai-bubble' : 'user-bubble'}">${msg.content}</div>`;
        el.msgList.appendChild(row);
    });
    el.msgList.scrollTop = el.msgList.scrollHeight;
}

lucide.createIcons();
