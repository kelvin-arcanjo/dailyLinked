const loginView = document.getElementById('login-view');
const platformInput = document.getElementById('platform');
const platformButtons = document.querySelectorAll('.platform-option');
const contentTextArea = document.getElementById('content');
const dashboardView = document.getElementById('dashboard-view');
const userAvatar = document.getElementById('user-avatar');
const userName = document.getElementById('user-name');
const userEmail = document.getElementById('user-email');
const logoutBtn = document.getElementById('logout-btn');
const scheduleForm = document.getElementById('schedule-form');
const submitBtn = scheduleForm ? scheduleForm.querySelector('button[type="submit"]') : null;
const mediaInput = document.getElementById('media');
const previewContainer = document.getElementById('media-preview-container');
const imagePreview = document.getElementById('image-preview');
const videoPreview = document.getElementById('video-preview');
const removeMediaBtn = document.getElementById('remove-media-btn');
const scheduledAtInput = document.getElementById('scheduled-at');
const feedbackEl = document.getElementById('feedback');
const postsListEl = document.getElementById('posts-list');

if (platformInput && platformButtons.length > 0) {
    platformButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const selected = btn.dataset.platform;
            platformInput.value = selected;

            platformButtons.forEach((item) => item.classList.remove('active'));
            btn.classList.add('active');

            if (contentTextArea) {
                contentTextArea.placeholder =
                    selected === 'tiktok'
                        ? 'Escreve a legenda do vídeo para o TikTok (#hashtags, resumo técnico)...'
                        : 'Partilha a evolução de um projeto, arquitetura ou aprendizagem técnica...';
            }
        });
    });
}

const showFeedback = (message, type = 'success') => {
    feedbackEl.textContent = message;
    feedbackEl.className = `alert alert-${type}`;
    feedbackEl.classList.remove('hidden');
    setTimeout(() => feedbackEl.classList.add('hidden'), 5000);
};

// Preview, image or video...

const clearMediaSelection = () => {
    mediaInput.value = '';
    previewContainer.classList.add('hidden');
    imagePreview.classList.add('hidden');
    imagePreview.src = '';
    videoPreview.classList.add('hidden');
    videoPreview.src = '';
};

mediaInput.addEventListener('change', () => {
    const file = mediaInput.files[0];
    if (!file) {
        clearMediaSelection();
        return;
    }

    const objectUrl = URL.createObjectURL(file);
    previewContainer.classList.remove('hidden');

    if (file.type.startsWith('video/')) {
        imagePreview.classList.add('hidden');
        videoPreview.src = objectUrl;
        videoPreview.classList.remove('hidden');
    } else {
        videoPreview.classList.add('hidden');
        imagePreview.src = objectUrl;
        imagePreview.classList.remove('hidden');
    }
});

removeMediaBtn.addEventListener('click', clearMediaSelection);

// Capturing a JWT token from an OAuth redirect (?token=...)

const urlParams = new URLSearchParams(window.location.search);
const urlToken = urlParams.get('token');
if (urlToken) {
    localStorage.setItem('dailylinked_token', urlToken);
    window.history.replaceState({}, document.title, '/');
}

const getToken = () => localStorage.getItem('dailylinked_token');

const logout = () => {
    localStorage.removeItem('dailylinked_token');
    dashboardView.classList.add('hidden');
    loginView.classList.remove('hidden');
};

logoutBtn.addEventListener('click', logout);

const loadProfile = async () => {
    const token = getToken();
    if (!token) {
        loginView.classList.remove('hidden');
        return;
    }

    try {
        const res = await fetch('/profile', {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!res.ok) throw new Error('Sessão inválida ou expirada');

        const data = await res.json();
        const user = data.user || data;

        userName.textContent = user.name || 'Utilizador LinkedIn';
        userEmail.textContent = user.email || '';
        if (user.avatar_url) {
            userAvatar.src = user.avatar_url;
        } else {
            userAvatar.style.display = 'none';
        }

        loginView.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        loadPosts();
    } catch (err) {
        console.error(err);
        logout();
    }
};

const escapeHtml = (str = '') =>
    String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

let lastPostsSignature = '';
const refreshPostsBtn = document.getElementById('refresh-posts-btn');

if (refreshPostsBtn) {
    refreshPostsBtn.addEventListener('click', () => {
        lastPostsSignature = '';
        loadPosts();
    });
}

const loadPosts = async () => {
    const token = getToken();
    if (!token) return;

    try {
        const res = await fetch('/posts', {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        const posts = data.posts || [];

        const signature = posts
            .map((p) => `${p.id}:${p.status}:${p.platform}:${p.media_type || ''}:${p.scheduled_at}`)
            .join('|');

        if (signature === lastPostsSignature) return;
        lastPostsSignature = signature;

        if (posts.length === 0) {
            postsListEl.innerHTML = '<p style="color:#64748b; font-size:0.85rem; margin:8px 0;">Ainda não tens publicações agendadas.</p>';
            return;
        }

        const visiblePosts = posts.slice(0, 6);

        postsListEl.innerHTML = visiblePosts.map((post) => {
            const dateFormatted = new Date(post.scheduled_at).toLocaleString('pt-PT', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
            const status = escapeHtml(post.status || 'pending');
            const platform = (post.platform || 'linkedin').toLowerCase();
            const platformBadge = `<span class="badge" style="background:${platform === 'tiktok' ? '#000000' : '#01264b'}; color:#ffffff;">${escapeHtml(platform.toUpperCase())}</span>`;
            const videoBadge = platform === 'tiktok' && post.media_type === 'video'
                ? `<span class="badge" style="background:#e8f3ff; color:#0a66c2;">VÍDEO</span>`
                : '';
            const tooltip = post.error_message ? ` title="${escapeHtml(post.error_message)}"` : '';

            return `
                <div class="post-node-item is-${status}"${tooltip}>
                    <div class="post-node-left">
                        <span class="badge badge-${status}">${status}</span>
                        ${platformBadge}
                        ${videoBadge}
                    </div>
                    <span class="post-node-date">${escapeHtml(dateFormatted)}</span>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.error('Erro ao carregar posts:', err);
        postsListEl.innerHTML = '<p style="color:#721c24; font-size:0.85rem;">Erro ao carregar fila de publicações.</p>';
    }
};

scheduleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = getToken();
    const content = (contentTextArea ? contentTextArea.value : '').trim();
    const rawDate = scheduledAtInput.value;

    if (!token) {
        showFeedback('Sessão expirada. Faz login novamente.', 'error');
        return;
    }

    if (!content || !rawDate) return;

    const platform = platformInput ? platformInput.value : 'linkedin';
    const formData = new FormData();
    formData.append('platform', platform);
    formData.append('content', content);
    formData.append('scheduled_at', new Date(rawDate).toISOString());

    if (mediaInput.files[0]) {
        formData.append('media', mediaInput.files[0]);
    }

    const originalHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.classList.add('btn-loading');
        submitBtn.innerHTML = '<span class="loader-dots" aria-label="A processar"><span></span><span></span><span></span></span>';
    }

    try {
        const res = await fetch('/posts', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: formData
        });

        const data = await res.json();

        if (!res.ok) {
            showFeedback(data.error || 'Erro ao agendar publicação.', 'error');
            return;
        }

        showFeedback('Publicação agendada com sucesso!', 'success');
        if (contentTextArea) contentTextArea.value = '';
        scheduledAtInput.value = '';
        clearMediaSelection();
        lastPostsSignature = '';
        loadPosts();

        if (platformInput && platformButtons.length > 0) {
        platformInput.value = 'linkedin';
        platformButtons.forEach((item) => {
            item.classList.toggle('active', item.dataset.platform === 'linkedin');
    });

    if (contentTextArea) {
        contentTextArea.placeholder = 'Partilha a evolução de um projeto, arquitetura ou aprendizagem técnica...';
    }
}

    } catch (err) {
        console.error(err);
        showFeedback('Falha de comunicação com o servidor.', 'error');

    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('btn-loading');
            submitBtn.innerHTML = originalHtml;
        }
    }
});

setInterval(() => {
    if (getToken() && !dashboardView.classList.contains('hidden')) {
        loadPosts();
    }
}, 15000);

loadProfile();