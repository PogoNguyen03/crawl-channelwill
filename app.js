const express = require('express');
const ExcelJS = require('exceljs');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const UserAgent = require('user-agents');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');

// Thêm đoạn này vào đầu app.js
const { app: electronApp } = require('electron');
const userDataPath = electronApp ? electronApp.getPath('userData') : __dirname;

const dir = path.join(userDataPath, 'data');
const tempDir = path.join(userDataPath, 'temp');
// Các biến này sẽ đảm bảo app có quyền tạo file Excel và thư mục tạm
puppeteer.use(StealthPlugin());
const app = express();
app.use(express.json());
app.set('view engine', 'ejs');

let progress = {
    total: 0,
    success: 0,
    attempts: 0,    // Tổng số lần đã thử (bao gồm cả retry)
    retries: 0,     // Riêng số lần phải thử lại
    started: 0,     // Số thứ tự nick đang thực hiện (1, 2, 3...)
    logs: ["Sẵn sàng"],
    isRunning: false,
    currentFile: "",
    downloadPath: ""
};

// const dir = './data';
const filePath = path.join(dir, 'results.xlsx');
// const tempDir = path.join(__dirname, 'temp');

// --- HÀM DỌN DẸP KHI KHỞI ĐỘNG ---
function cleanTempDir() {
    if (fs.existsSync(tempDir)) {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
            console.log("🧹 Đã dọn dẹp thư mục tạm.");
        } catch (err) {
            console.error("⚠️ Không thể dọn dẹp thư mục tạm:", err.message);
        }
    }
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);
}
cleanTempDir(); // Chạy ngay khi bật app

if (!fs.existsSync(dir)) fs.mkdirSync(dir);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function addLog(message) {
    const time = new Date().toLocaleTimeString();
    progress.logs.push(`[${time}] ${message}`);
    if (progress.logs.length > 50) progress.logs.shift();
}

/* ================== CONFIG MAILSAC ================== */
const MAILSAC_API_KEY = 'k_Z5cjmMlOn5obyjznykPWJ3TPeJfexQf145'; // Thay Key của bạn vào đây

async function getVerificationLink(email, threadId) {
    addLog(`[Luồng ${threadId}] 🔍 Đang quét hộp thư tìm link xác thực: ${email}`);
    
    for (let i = 0; i < 12; i++) {
        try {
            const headers = { "Mailsac-Key": MAILSAC_API_KEY };
            const listUrl = `https://mailsac.com/api/addresses/${email}/messages`;
            const resList = await axios.get(listUrl, { headers });
            
            if (resList.data && resList.data.length > 0) {
                const msgId = resList.data[0]._id;
                
                // Lấy nội dung TEXT/HTML
                const textUrl = `https://mailsac.com/api/text/${email}/${msgId}`;
                const resText = await axios.get(textUrl, { headers });
                const content = resText.data;

                // CHỈNH SỬA REGEX: Tìm link nằm ngay sau href=
                // Regex này sẽ bắt đầu từ href= và lấy toàn bộ link cho đến khi gặp khoảng trắng hoặc dấu đóng thẻ >
                const linkMatch = content.match(/href=(https:\/\/emailtrack\.channelwill\.com\/ls\/click\?upn=[^\s"'>]+)/);
                
                if (linkMatch && linkMatch[1]) {
                    const finalLink = linkMatch[1];
                    addLog(`[Luồng ${threadId}] 🔗 Đã lấy đúng link xác thực (href).`);
                    return finalLink;
                } else {
                    addLog(`[Luồng ${threadId}] ⚠️ Đã thấy mail nhưng link href chưa xuất hiện.`);
                }
            }
        } catch (e) {
            addLog(`[Luồng ${threadId}] ❌ Lỗi kết nối Mailsac: ${e.message}`);
        }
        await sleep(5000);
    }
    return null;
}

/* ================== CORE LOGIC ================== */

async function createOneAccount(hoList, tenList, threadId, isHeadless, savePath, paypalAddress) {
    let resultStatus = false;
    const ho = hoList[Math.floor(Math.random() * hoList.length)];
    const ten = tenList[Math.floor(Math.random() * tenList.length)];
    
    // TẠO EMAIL NGẪU NHIÊN ĐỂ SỬ DỤNG VỚI MAILSAC
    const randomID = crypto.randomBytes(4).toString('hex');
    const email = `${ten.toLowerCase()}${ho.toLowerCase()}${randomID}@mailsac.com`.replace(/\s/g, '');
    const password = "At" + crypto.randomBytes(4).toString('hex') + "@123";

    // LOG THÔNG TIN EMAIL SỬ DỤNG
    addLog(`[Luồng ${threadId}] 📧 Sử dụng Email Mailsac: ${email}`);

    const profilePath = path.join(tempDir, `thr_${threadId}_${crypto.randomBytes(5).toString('hex')}`);
    const browser = await puppeteer.launch({
        headless: isHeadless ? "new" : false,
        userDataDir: profilePath,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });

        addLog(`[Luồng ${threadId}] 🚀 Truy cập trang đăng ký...`);
        await page.goto('https://affiliate.channelwill.com/signup', { waitUntil: 'networkidle2' });

        // --- BƯỚC 1: THÔNG TIN CÁ NHÂN ---
        await page.waitForSelector('#PolarisTextField1');
        await page.type('#PolarisTextField1', ten, { delay: 30 });
        await page.type('#PolarisTextField2', ho, { delay: 30 });
        await page.type('#PolarisTextField3', email, { delay: 30 });
        await page.type('#PolarisTextField4', password, { delay: 30 });
        await page.type('#PolarisTextField5', password, { delay: 30 });

        await validateAndFill(page, '#PolarisTextField1', ten, threadId);
        await validateAndFill(page, '#PolarisTextField2', ho, threadId);
        await validateAndFill(page, '#PolarisTextField3', email, threadId);

        await sleep(2000);
        await clickNextButton(page, threadId);

        // --- BƯỚC 2: LOẠI ĐỐI TÁC & PLAN ---
        await page.waitForSelector('#PolarisSelect1', { timeout: 15000 });

        // Tạo mảng chứa các option hợp lệ: 0, 1, 2, 3, 4, 10
        const partnerOptions = ['0', '1', '2', '3', '4', '10'];
        const randomPartnerType = partnerOptions[Math.floor(Math.random() * partnerOptions.length)];

        // Thực hiện chọn ngẫu nhiên
        await page.select('#PolarisSelect1', randomPartnerType);

        // Thêm Log để bạn biết luồng đó đã chọn loại đối tác nào (tùy chọn)
        const partnerLabels = { '0': 'Shopify expert', '1': 'App provider', '2': 'Influencer', '3': 'Agency', '4': 'Shopify merchant', '10': 'Other' };
        addLog(`[Luồng ${threadId}] 👤 Partner Type được chọn: ${partnerLabels[randomPartnerType]}`);

        // Điền Promotion Plan = Họ + Tên
        await page.type('#PolarisTextField6', `${ho} ${ten}`, { delay: 30 });
        await validateAndFill(page, '#PolarisTextField6', `${ho} ${ten}`, threadId);

        await sleep(2000); 
        await clickNextButton(page, threadId);

        // --- BƯỚC 3: PAYPAL ADDRESS ---
        await page.waitForSelector('input.Polaris-TextField__Input', { timeout: 15000 });
        await page.evaluate((pp) => {
            const inputs = document.querySelectorAll('input.Polaris-TextField__Input');
            const ppInput = inputs[inputs.length - 1];
            if (ppInput) {
                ppInput.value = '';
                ppInput.focus();
            }
        }, paypalAddress);
        await page.keyboard.type(paypalAddress, { delay: 50 });

        await sleep(3000);
        await clickNextButton(page, threadId);

        // --- BƯỚC 4: XÁC THỰC EMAIL (CHẠY ĐÈ LÊN TAB HIỆN TẠI) ---
        addLog(`[Luồng ${threadId}] ⏳ Đang chờ nhận mail xác thực...`);
        const verifyLink = await getVerificationLink(email, threadId);

        if (verifyLink) {
            addLog(`[Luồng ${threadId}] 🔄 Đang truy cập link xác thực trực tiếp...`);
            
            // Điều hướng tab hiện tại đến link xác thực
            await page.goto(verifyLink, { waitUntil: 'networkidle2' });
            
            // Chờ 5 giây để trang xác thực xử lý thành công
            await sleep(5000); 

            // Lưu dữ liệu vào Excel (6 cột)
            // safeSaveExcel sẽ nhận dữ liệu bao gồm: Họ, Tên, Email, Password, PaypalAddress, Ngày tạo
            await safeSaveExcel([ho, ten, email, password, paypalAddress, new Date().toLocaleString()], savePath);
            
            addLog(`[Luồng ${threadId}] ✅ TẠO TÀI KHOẢN THÀNH CÔNG: ${email}`);
            resultStatus = true;
        } else {
            addLog(`[Luồng ${threadId}] ❌ Thất bại: Không lấy được link từ thẻ href.`);
        }

    } catch (e) {
        addLog(`[Luồng ${threadId}] ❌ Lỗi: ${e.message.slice(0, 60)}`);
    } finally {
        await browser.close();
        if (fs.existsSync(profilePath)) try { fs.rmSync(profilePath, { recursive: true, force: true }); } catch(err) {}
    }
    return resultStatus;
}

// Hàm kiểm tra xem input có dữ liệu chưa, nếu chưa thì điền lại
async function validateAndFill(page, selector, value, threadId) {
    let isValid = false;
    let attempts = 0;
    
    while (!isValid && attempts < 3) {
        attempts++;
        const currentVal = await page.$eval(selector, el => el.value).catch(() => "");
        
        if (!currentVal || currentVal.trim() === "") {
            addLog(`[Luồng ${threadId}] ⚠️ Ô ${selector} trống, đang điền lại (Lần ${attempts})...`);
            await page.click(selector, { clickCount: 3 }); // Bôi đen hết để ghi đè
            await page.keyboard.press('Backspace');
            await page.type(selector, value, { delay: 50 });
            await sleep(1000);
        } else {
            isValid = true;
        }
    }
}

// Hàm hỗ trợ nhấn nút Next chính xác cho Polaris
async function clickNextButton(page, threadId) {
    try {
        await page.waitForFunction(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Next') || b.innerText.includes('Submit'));
            return btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true';
        }, { timeout: 10000 });

        await page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Next') || b.innerText.includes('Submit'));
            if (btn) btn.click();
        });
        await sleep(2000); // Đợi hiệu ứng chuyển trang
    } catch (err) {
        throw new Error("Không thể nhấn nút Next: " + err.message);
    }
}

/* ================== SERVER ROUTES ================== */

let fileLock = false;
async function safeSaveExcel(rowData, targetPath) {
    while (fileLock) await sleep(200);
    fileLock = true;
    try {
        const workbook = new ExcelJS.Workbook();
        if (fs.existsSync(targetPath)) { await workbook.xlsx.readFile(targetPath); }
        let sheet = workbook.getWorksheet('Results') || workbook.addWorksheet('Results');
        if (sheet.rowCount === 0) {
            sheet.columns = [
                { header: 'Họ', width: 15 }, { header: 'Tên', width: 15 },
                { header: 'Email', width: 40 }, { header: 'Mật khẩu', width: 30 },
                { header: 'Paypal', width: 30 }, { header: 'Ngày tạo', width: 22 }
            ];
        }
        sheet.addRow(rowData);
        await workbook.xlsx.writeFile(targetPath);
        progress.success++;
    } catch (err) { console.error("Lỗi ghi file:", err); } 
    finally { fileLock = false; }
}

app.post('/start', async (req, res) => {
    const { hoList, tenList, quantity, concurrency, isHeadless, maxRetries = 3, paypalAddress } = req.body;
    if (progress.isRunning) return res.json({ status: 'busy' });

    const fileInfo = getUniqueFilePath(quantity);
    const totalTarget = parseInt(quantity);
    const retryLimit = parseInt(maxRetries);

    // Reset lại progress với các biến mới
    progress = {
        total: totalTarget,
        success: 0,
        attempts: 0,
        retries: 0,
        started: 0,
        logs: [`🚀 File: ${fileInfo.fileName} | Mục tiêu: ${totalTarget} tài khoản`],
        isRunning: true,
        currentFile: fileInfo.fileName,
        downloadPath: fileInfo.fullPath
    };

    const runWorker = async (threadId) => {
        while (progress.isRunning) {
            // Dừng nếu đã đạt đủ số lượng thành công hoặc đã duyệt hết các suất
            if (progress.success >= totalTarget || progress.started >= totalTarget) break;

            progress.started++; // Đây là số thứ tự tài khoản (không tăng khi retry)
            let currentAccountIndex = progress.started; 
            let attemptForThisAccount = 0;
            let isSuccessful = false;

            while (attemptForThisAccount < retryLimit && !isSuccessful && progress.isRunning) {
                attemptForThisAccount++;
                progress.attempts++; // Tổng số lần chạy browser
                
                if (attemptForThisAccount > 1) {
                    progress.retries++; // Tăng biến đếm retry nếu không phải lần đầu
                }

                const logPrefix = `[Luồng ${threadId}][Nick ${currentAccountIndex}]`;
                addLog(`${logPrefix} Thử lần ${attemptForThisAccount}/${retryLimit}...`);

                try {
                    // TRUYỀN THÊM paypalAddress vào đối số cuối cùng
                    isSuccessful = await createOneAccount(hoList, tenList, threadId, isHeadless, progress.downloadPath, paypalAddress);
                    if (isSuccessful) break; 
                } catch (err) {
                    addLog(`${logPrefix} Lỗi: ${err.message}`);
                }

                if (!isSuccessful && attemptForThisAccount < retryLimit) {
                    await sleep(3000);
                }
            }

            if (!isSuccessful) {
                addLog(`[Luồng ${threadId}] ⛔ Nick ${currentAccountIndex} thất bại sau ${retryLimit} lần.`);
            }

            await sleep(2000);
        }
    };

    const limit = Math.min(parseInt(concurrency), totalTarget);
    const workers = [];
    for (let i = 1; i <= limit; i++) {
        workers.push(runWorker(i));
        await sleep(1500);
    }

    Promise.all(workers).then(() => {
        progress.isRunning = false;
        addLog(`🏁 HOÀN TẤT: Đã tạo ${progress.success} tài khoản.`);
    });

    res.json({ status: 'started' });
});

function getUniqueFilePath(quantity) {
    let index = 1;
    let fileName;
    let fullPath;

    // Lặp cho đến khi tìm được tên file chưa tồn tại
    do {
        fileName = `results(${quantity})_${index}.xlsx`;
        fullPath = path.join(dir, fileName);
        index++;
    } while (fs.existsSync(fullPath));

    return { fullPath, fileName };
}
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.get('/status', (req, res) => res.json(progress));
app.get('/download', (req, res) => {
    if (progress.downloadPath && fs.existsSync(progress.downloadPath)) {
        res.download(progress.downloadPath);
    } else {
        res.status(404).send("Không tìm thấy file kết quả.");
    }
});
app.get('/', (req, res) => res.render('index'));

app.listen(3000, () => console.log('🚀 Server is running at http://localhost:3000'));