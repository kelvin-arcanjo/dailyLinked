const express = require('express');
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

const { redirectToLinkedIn, handleLinkedInCallback, redirectToTikTok, handleTikTokCallback,  getProfile } = require('./controllers/authController');
const { verifyToken } = require('./middlewares/authMiddleware');
const { createPost, getUserPosts } = require('./controllers/postController');
const { startScheduler } = require('./jobs/postScheduler');
const upload = require('./middlewares/uploadMiddleware')

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('src/public'));

app.get('/', (req, res) => {
    res.send({ status: 'dailyLinked API is running ' });
});

// Auth Routes...
app.get('/auth/linkedin', redirectToLinkedIn);
app.get('/auth/linkedin/callback', handleLinkedInCallback);
app.get('/auth/tiktok', redirectToTikTok);
app.get('/auth/tiktok/callback', handleTikTokCallback);
app.get('/profile', verifyToken, getProfile);

// Post Scheduling Routes...
app.post('/posts', verifyToken, upload.single('media'),createPost);
app.get('/posts', verifyToken, getUserPosts);

// Health check to monitorization of deploy in production...
app.get('/health', (req, res) => {
    res.status(200).json({
        status: 'ok',
        service: 'dailyLinked',
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

// Server entry point...
app.listen(PORT, () => {
    console.log(`Servidor a rodar na porta ${PORT}`);
    startScheduler();
});


    
