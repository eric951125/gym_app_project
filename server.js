const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path'); // 💡 新增這行：引入路徑處理套件

const app = express();
app.use(cors());
app.use(express.json()); // 解析前端傳來的 JSON 資料
// 💡 新增這行：教 Express 把資料夾裡面的 index.html, style.css, script.js 當作靜態檔案傳出去！
app.use(express.static(__dirname));

// 智慧適應：優先讀取雲端平台的環境變數 (Environment Variables)，本機測試則自動切回預設值
const db = mysql.createConnection({
 host: process.env.DB_HOST || 'localhost',
 user: process.env.DB_USER || 'root',
 password: process.env.DB_PASSWORD || 'root',
 database: process.env.DB_NAME || 'gym_app',
 port: process.env.DB_PORT || 3306,
 // 如果連線到如 Aiven 或 Clever Cloud 等遠端安全 MySQL，有時雲端供應商會要求開啟 SSL 安全憑證，可視需要解開此行：
 // ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : null
});
// 測試連線狀態
db.connect((err) => {
 if (err) {
 console.error(' 雲端資料庫連線失敗，原因：', err.message);
 return;
 }
 console.log(' 成功通往遠端雲端資料庫！資料鏈結建立完畢。');
});


// 測試連線
db.connect((err) => {
    if (err) {
        console.error('資料庫連線失敗：', err);
        return;
    }
    console.log('🎉 成功連線到 MySQL 資料庫 gym_app！');
});

// ==========================================
// 🔐 使用者帳號 API 區塊
// ==========================================

// 註冊新帳號 (POST)
app.post('/api/register', (req, res) => {
    const { username, password } = req.body;
    
    // 檢查帳號密碼是否有填寫
    if (!username || !password) {
        return res.status(400).json({ error: '帳號與密碼為必填！' });
    }

    const sql = 'INSERT INTO Users (username, password) VALUES (?, ?)';
    db.query(sql, [username, password], (err, result) => {
        if (err) {
            // MySQL 錯誤碼 1062 代表 UNIQUE 限制衝突 (帳號已被註冊)
            if (err.code === 'ER_DUP_ENTRY') {
                return res.status(400).json({ error: '這個帳號已經被註冊過囉！' });
            }
            return res.status(500).json({ error: err.message });
        }
        res.json({ message: '註冊成功！', userId: result.insertId });
    });
});

// 登入系統 (POST) - 明確提示版
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    
    // 步驟一：先去資料庫找「有沒有這個帳號」
    const checkUserSql = 'SELECT user_id, username, password FROM Users WHERE username = ?';
    db.query(checkUserSql, [username], (err, users) => {
        if (err) return res.status(500).json({ error: err.message });
        
        // 如果陣列長度是 0，代表資料庫根本沒這個人
        if (users.length === 0) {
            return res.status(401).json({ error: '此帳號未註冊，請先點擊下方建立帳號！' });
        }
        
        // 步驟二：帳號存在，接著核對密碼
        const user = users[0];
        if (user.password !== password) {
            return res.status(401).json({ error: '密碼錯誤，請再試一次！' });
        }
        
        // 帳號密碼都對，登入成功！
        res.json({ message: '登入成功！', user: { user_id: user.user_id, username: user.username } });
    });
});

// ==========================================
// 🏋️ 健身動作 API 區塊
// ==========================================

// 1. 取得所有健身動作 (GET)
app.get('/api/exercises', (req, res) => {
    const sql = 'SELECT * FROM Exercises';
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results); // 將資料庫抓到的結果回傳給前端
    });
});

// 2. 新增一個健身動作 (POST)
app.post('/api/exercises', (req, res) => {
    // 多接收了一個 description (動作要領)
    const { name, muscle_group, default_video_url, description } = req.body; 
    
    const sql = 'INSERT INTO Exercises (name, muscle_group, default_video_url, description) VALUES (?, ?, ?, ?)';
    
    db.query(sql, [name, muscle_group, default_video_url, description], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '動作新增成功！', id: result.insertId });
    });
});

// 2-1. 編輯健身動作基本資料 (PUT)
app.put('/api/exercises/detail/:id', (req, res) => {
    const exerciseId = req.params.id;
    const { name, muscle_group, default_video_url } = req.body;
    
    const sql = 'UPDATE Exercises SET name = ?, muscle_group = ?, default_video_url = ? WHERE exercise_id = ?';
    
    db.query(sql, [name, muscle_group, default_video_url, exerciseId], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '動作資料更新成功！' });
    });
});

// 2-2. 刪除健身動作 (DELETE) - 💡 展示資料庫防呆機制
app.delete('/api/exercises/:id', (req, res) => {
    const exerciseId = req.params.id;
    const sql = 'DELETE FROM Exercises WHERE exercise_id = ?';
    
    db.query(sql, [exerciseId], (err, result) => {
        if (err) {
            // 資料庫關聯完整性防護：如果這個動作已經在 Workout_Logs 或 Templates 裡有紀錄，MySQL 會拒絕刪除
            if (err.code === 'ER_ROW_IS_REFERENCED_2') {
                return res.status(400).json({ error: '這個動作已經有訓練紀錄或被加入模板中，為確保資料完整性，無法刪除！' });
            }
            return res.status(500).json({ error: err.message });
        }
        res.json({ message: '動作已成功刪除！' });
    });
});

// ==========================================
// 📋 訓練模板 API 區塊
// ==========================================

// 3. 建立自訂訓練模板 (POST) - 💡 修改：從前端 body 接收真實 userId
app.post('/api/templates', (req, res) => {
    const { name, exerciseIds, userId } = req.body; // 👈 改成從 body 拿 userId
    
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });

    const insertTemplateSql = 'INSERT INTO Templates (user_id, name) VALUES (?, ?)';
    db.query(insertTemplateSql, [userId, name], (err, templateResult) => {
        if (err) return res.status(500).json({ error: err.message });

        const newTemplateId = templateResult.insertId;

        if (!exerciseIds || exerciseIds.length === 0) {
            return res.json({ message: '模板建立成功 (無動作)！' });
        }

        const values = exerciseIds.map(exId => [newTemplateId, exId]);
        const insertRelationsSql = 'INSERT INTO Template_Exercises (template_id, exercise_id) VALUES ?';

        db.query(insertRelationsSql, [values], (err, relationResult) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: '專屬模板與動作組合成功！', templateId: newTemplateId });
        });
    });
});

// 8. 取得特定使用者的訓練模板 (GET) - 💡 修改：從網址參數 (Query) 篩選 userId
app.get('/api/templates', (req, res) => {
    const userId = req.query.userId; // 👈 改成從網址參數 ?userId=xxx 拿取
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });

    const sql = `
        SELECT t.template_id, t.name AS template_name, e.exercise_id, e.name AS exercise_name, e.muscle_group
        FROM Templates t
        LEFT JOIN Template_Exercises te ON t.template_id = te.template_id
        LEFT JOIN Exercises e ON te.exercise_id = e.exercise_id
        WHERE t.user_id = ?
        ORDER BY t.template_id DESC
    `;
    
    db.query(sql, [userId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        
        const templatesMap = {};
        results.forEach(row => {
            if (!templatesMap[row.template_id]) {
                templatesMap[row.template_id] = {
                    id: row.template_id,
                    name: row.template_name,
                    exercises: []
                };
            }
            if (row.exercise_id) {
                templatesMap[row.template_id].exercises.push({
                    id: row.exercise_id,
                    name: row.exercise_name,
                    muscle: row.muscle_group
                });
            }
        });
        res.json(Object.values(templatesMap));
    });
});


// ==========================================
// 📅 訓練紀錄 API 區塊
// ==========================================

// 4. 新增一筆訓練紀錄 (POST) - 💡 修改：從前端 body 接收真實 userId
app.post('/api/logs', (req, res) => {
    const { exerciseId, weight, reps, logDate, userId } = req.body; // 👈 改成從 body 拿 userId
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });

    const sql = 'INSERT INTO Workout_Logs (user_id, exercise_id, weight, reps, log_date) VALUES (?, ?, ?, ?, ?)';
    db.query(sql, [userId, exerciseId, weight, reps, logDate], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '訓練紀錄新增成功！', logId: result.insertId });
    });
});

// 5. 取得特定使用者的訓練紀錄 (GET)
app.get('/api/logs', (req, res) => {
    const userId = req.query.userId; 
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });
    
    // 💡 關鍵修改：在 SELECT 後面補上 wl.exercise_id
    const sql = `
        SELECT wl.log_id, wl.exercise_id, wl.weight, wl.reps, wl.log_date, e.name AS exercise_name
        FROM Workout_Logs wl
        JOIN Exercises e ON wl.exercise_id = e.exercise_id
        WHERE wl.user_id = ?
        ORDER BY wl.log_date DESC, wl.log_id DESC
    `;
    
    db.query(sql, [userId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results);
    });
});


// ==========================================
// 🏆 個人破紀錄 (PR) API 區塊
// ==========================================

// 6. 取得特定使用者的最高紀錄 (GET) - 💡 修改：從網址參數 (Query) 篩選 userId
app.get('/api/prs', (req, res) => {
    const userId = req.query.userId; // 👈 改成從網址參數 ?userId=xxx 拿取
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });
    
    const sql = `
        SELECT e.name AS exercise_name, MAX(wl.weight) AS pr_weight
        FROM Workout_Logs wl
        JOIN Exercises e ON wl.exercise_id = e.exercise_id
        WHERE wl.user_id = ?
        GROUP BY wl.exercise_id, e.name
        ORDER BY pr_weight DESC
    `;
    
    db.query(sql, [userId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results); 
    });
});

// 7. 刪除一筆訓練紀錄 (DELETE)
app.delete('/api/logs/:id', (req, res) => {
    const logId = req.params.id; // 從網址列抓取要刪除的紀錄 ID

    // 使用 DELETE 語法從 Workout_Logs 表中移除資料
    const sql = 'DELETE FROM Workout_Logs WHERE log_id = ?';
    
    db.query(sql, [logId], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ message: '找不到該筆紀錄' });
        }
        res.json({ message: '訓練紀錄已成功刪除！' });
    });
});

// 8. 取得使用者的所有訓練模板與其包含的動作 (GET) - 再次展現 JOIN 威力！
app.get('/api/templates', (req, res) => {
    const userId = 1; // 綁定測試使用者

    // 這段 SQL 透過中介表將 Templates 和 Exercises 串接起來
    const sql = `
        SELECT t.template_id, t.name AS template_name, e.exercise_id, e.name AS exercise_name, e.muscle_group
        FROM Templates t
        LEFT JOIN Template_Exercises te ON t.template_id = te.template_id
        LEFT JOIN Exercises e ON te.exercise_id = e.exercise_id
        WHERE t.user_id = ?
        ORDER BY t.template_id DESC
    `;
    
    db.query(sql, [userId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        
        // 因為 JOIN 會讓同一個模板出現多筆紀錄 (每個動作一筆)，我們需要在後端把資料整理漂亮
        const templatesMap = {};
        results.forEach(row => {
            if (!templatesMap[row.template_id]) {
                templatesMap[row.template_id] = {
                    id: row.template_id,
                    name: row.template_name,
                    exercises: []
                };
            }
            // 如果這個模板有綁定動作，就加進陣列裡
            if (row.exercise_id) {
                templatesMap[row.template_id].exercises.push({
                    id: row.exercise_id,
                    name: row.exercise_name,
                    muscle: row.muscle_group
                });
            }
        });

        // 將整理好的物件轉換回陣列傳給前端
        res.json(Object.values(templatesMap));
    });
});

// 9. 更新動作要領 (PUT) - 展現 UPDATE 語法！
app.put('/api/exercises/:id', (req, res) => {
    const exerciseId = req.params.id;
    const { description } = req.body;
    
    const sql = 'UPDATE Exercises SET description = ? WHERE exercise_id = ?';
    
    db.query(sql, [description, exerciseId], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '動作要領更新成功！' });
    });
});

// 10. 取得特定動作的「最新一筆」紀錄 (GET) - 漸進式超負荷提示
app.get('/api/logs/latest/:exerciseId', (req, res) => {
    const exerciseId = req.params.exerciseId;
    
    // SQL 魔法：根據日期和 ID 遞減排序，並且 LIMIT 1 只拿第一筆！
    const sql = `
        SELECT weight, reps, log_date 
        FROM Workout_Logs 
        WHERE exercise_id = ? 
        ORDER BY log_date DESC, log_id DESC 
        LIMIT 1
    `;
    
    db.query(sql, [exerciseId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        
        // 如果這個動作還沒有任何紀錄，回傳 null
        if (results.length === 0) {
            return res.json(null); 
        }
        res.json(results[0]);
    });
});

// ==========================================
// 📹 自訂教學影片 API 區塊 (user_saved_videos)
// ==========================================

// 1. 取得特定使用者在特定動作下儲存的所有自訂影片 (GET)
app.get('/api/exercises/videos/:exerciseId', (req, res) => {
    const exerciseId = req.params.exerciseId;
    const userId = req.query.userId;
    
    if (!userId) return res.status(400).json({ error: '缺少使用者 ID' });

    const sql = 'SELECT video_id, title, video_url FROM user_saved_videos WHERE user_id = ? AND exercise_id = ? ORDER BY video_id DESC';
    db.query(sql, [userId, exerciseId], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(results);
    });
});

// 2. 新增一部自訂教學影片 (POST)
app.post('/api/exercises/videos', (req, res) => {
    const { userId, exerciseId, title, videoUrl } = req.body;
    
    if (!userId || !exerciseId || !title || !videoUrl) {
        return res.status(400).json({ error: '欄位填寫不完整！' });
    }

    const sql = 'INSERT INTO user_saved_videos (user_id, exercise_id, title, video_url) VALUES (?, ?, ?, ?)';
    db.query(sql, [userId, exerciseId, title, videoUrl], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '成功新增專屬教學影片！', videoId: result.insertId });
    });
});

// 3. 刪除自訂教學影片 (DELETE)
app.delete('/api/exercises/videos/:videoId', (req, res) => {
    const videoId = req.params.videoId;
    
    const sql = 'DELETE FROM user_saved_videos WHERE video_id = ?';
    db.query(sql, [videoId], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: '影片已成功刪除！' });
    });
});

// 關鍵修改：生產環境的 Port 必須由雲端平台隨機分發 (process.env.PORT)
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
 console.log(` ProFit 後端引擎已成功在 Port ${PORT} 點火啟動...`);
});
