import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, collection, onSnapshot, query, orderBy, doc, updateDoc, getDoc, serverTimestamp, limit } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyBU1z-NWFaCV9ch96fVx6VFvTjOropARnU",
    authDomain: "foai-2abef.firebaseapp.com",
    projectId: "foai-2abef",
    storageBucket: "foai-2abef.firebasestorage.app",
    messagingSenderId: "842773829125",
    appId: "1:842773829125:web:2bb936f358579c3f22ee6c",
};

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

let activeTicketId = null;
let chatUnsub = null;
let knownTicketIds = new Set();

const el = {
    ticketsBox   : document.getElementById('tickets-container'),
    chatArea     : document.getElementById('chat-window'),
    replyBox     : document.getElementById('reply-box'),
    replyForm    : document.getElementById('reply-form'),
    replyInput   : document.getElementById('reply-input'),
    btnResolve   : document.getElementById('btn-resolve'),
    activeName   : document.getElementById('active-user-name'),
    activeStatus : document.getElementById('active-user-status'),
    statActive   : document.getElementById('stat-active'),
    summaryCard  : document.getElementById('summary-card'),
    summaryText  : document.getElementById('chat-summary-text'),
};

initDashboard();

function initDashboard() {
    const q = query(collection(db, "conversations"), orderBy("updatedAt", "desc"), limit(30));
    onSnapshot(q, (snap) => {
        el.ticketsBox.innerHTML = '';
        let activeCount = 0;
        let newestWaitingId = null;

        snap.forEach(docSnap => {
            const data = docSnap.data();
            const id = docSnap.id;
            if (data.status !== 'resolved') activeCount++;
            if (data.status === 'waiting' && !knownTicketIds.has(id)) {
                newestWaitingId = id;
                playNotificationSound();
            }
            knownTicketIds.add(id);

            const card = document.createElement('div');
            card.className = `ticket-card ${id === activeTicketId ? 'active' : ''}`;
            const isWaiting = data.status === 'waiting';
            card.innerHTML = `
                <div style="display:flex; justify-content:space-between;">
                    <strong>${data.userName}</strong>
                    ${isWaiting ? '<span class="badge-waiting">URGENT</span>' : ''}
                </div>
                <p>${(data.lastMessage || "").substring(0, 35)}...</p>
            `;
            card.onclick = () => selectTicket(id);
            el.ticketsBox.appendChild(card);
        });

        if (!activeTicketId && newestWaitingId) selectTicket(newestWaitingId);
        el.statActive.textContent = activeCount;
        lucide.createIcons();
    });
}

function selectTicket(id) {
    if (chatUnsub) chatUnsub();
    activeTicketId = id;
    el.replyBox.classList.remove('hidden');

    chatUnsub = onSnapshot(doc(db, "conversations", id), (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        el.activeName.textContent = d.userName;
        el.activeStatus.textContent = "Status: " + d.status.toUpperCase();
        
        // Handle Summary Display
        if (d.summary) {
            el.summaryCard.classList.remove('hidden');
            el.summaryText.textContent = d.summary;
        } else {
            el.summaryCard.classList.add('hidden');
        }
        
        el.chatArea.innerHTML = '';
        (d.history || []).forEach(m => {
            const bubble = document.createElement('div');
            bubble.className = `msg ${m.role === 'user' ? 'msg-user' : 'msg-agent'}`;
            bubble.textContent = m.content;
            el.chatArea.appendChild(bubble);
        });
        el.chatArea.scrollTop = el.chatArea.scrollHeight;
    });
}

el.replyForm.onsubmit = async (e) => {
    e.preventDefault();
    const text = el.replyInput.value.trim();
    if (!text || !activeTicketId) return;
    el.replyInput.value = '';
    const ticketRef = doc(db, "conversations", activeTicketId);
    const snap = await getDoc(ticketRef);
    if (snap.exists()) {
        const hist = snap.data().history || [];
        hist.push({ role: 'assistant', content: text, timestamp: Date.now() });
        await updateDoc(ticketRef, {
            history: hist,
            status: 'agent_active',
            lastMessage: text,
            updatedAt: serverTimestamp()
        });
    }
};

el.btnResolve.onclick = async () => {
    if (activeTicketId && confirm("Close this conversation?")) {
        await updateDoc(doc(db, "conversations", activeTicketId), { status: 'resolved' });
        activeTicketId = null;
        el.replyBox.classList.add('hidden');
        el.summaryCard.classList.add('hidden');
        el.chatArea.innerHTML = '<div style="text-align:center; padding: 100px; color:#475569;">Conversation Closed.</div>';
    }
};

function playNotificationSound() {
    try {
        const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
        audio.play();
    } catch(e) {}
}

lucide.createIcons();
