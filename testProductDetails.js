import puppeteerExtra from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import pool from './db.js'; 
import path from 'path';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const promptForEnter = (message) => {
    return new Promise(resolve => {
        import('node:readline').then(rlModule => {
            const rl = rlModule.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(message, (answer) => {
                rl.close();
                resolve(answer);
            });
        });
    });
};

async function randomMouseMove(page) {
    if (page.isClosed()) return;
    try {
        const viewport = page.viewport();
        if (!viewport) return;
        const targetX = getRandomInt(0, viewport.width);
        const targetY = getRandomInt(0, viewport.height);
        await page.mouse.move(targetX, targetY, { steps: getRandomInt(10, 25) });
    } catch (e) {}
}

async function runTest() {
    console.log("=== STARTING LIVE RECONNAISSANCE ON 1688 PRODUCT PAGES ===");

    let targetUrls = [];
    try {
        const result = await pool.query(`
            SELECT source_url, title_original 
            FROM showcase_products 
            WHERE source_url LIKE '%1688.com%' 
            LIMIT 30;
        `);
        targetUrls = result.rows;
        console.log(`[DB] Successfully retrieved ${targetUrls.length} product links.`);
        
        if (targetUrls.length === 0) {
            console.log("No links in the database! Run the showcase scraper first.");
            process.exit(0);
        }
    } catch (err) {
        console.error("Database query error:", err);
        process.exit(1);
    }

    puppeteerExtra.use(StealthPlugin());
    
    const browser = await puppeteerExtra.launch({
        headless: false,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-blink-features=AutomationControlled',
            '--window-size=1280,800',
        ],
        userDataDir: path.join(process.cwd(), 'puppeteer_profiles', 'alibaba1688_profile'),
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.evaluateOnNewDocument(`() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); }`);

    console.log("[BROWSER] Launched. Starting the crawling process...");

    for (let i = 0; i < targetUrls.length; i++) {
        const item = targetUrls[i];
        console.log(`\n[${i + 1}/${targetUrls.length}] Opening: ${item.title_original ? item.title_original.substring(0, 30) : 'Untitled'}...`);
        console.log(`URL: ${item.source_url}`);

        try {
            await page.goto(item.source_url, { waitUntil: 'domcontentloaded', timeout: 45000 });
            
            await delay(2000);
            const currentUrl = page.url();

            if (currentUrl.includes('login.1688.com') || currentUrl.includes('sec.1688.com') || currentUrl.includes('b2b.taobao.com')) {
                console.log('\n Captcha or login page detected.');
                console.log('Current URL:', currentUrl);
                
                await promptForEnter('PASS THE SLIDER/LOGIN MANUALLY IN THE BROWSER AND PRESS ENTER...');
                
                console.log('Reloading the product page...');
                await page.goto(item.source_url, { waitUntil: 'domcontentloaded', timeout: 45000 });
                await delay(3000);
            }

            console.log("Emulating human behavior (browsing the page)...");
            await randomMouseMove(page);
            await page.evaluate(() => window.scrollBy(0, 400));
            await delay(getRandomInt(1000, 2500));
            
            await randomMouseMove(page);
            await page.evaluate(() => window.scrollBy(0, 500));
            
            const priceFromPage = await page.evaluate(() => {
                const priceEl = document.querySelector('.price-text, .offer-price, .title-price');
                return priceEl ? priceEl.innerText.trim() : 'Price not found in DOM';
            });

            console.log(`Success! Price on page: ${priceFromPage}`);

            const waitTime = getRandomInt(1000, 2200);
            console.log(`⏳ Waiting ${waitTime / 1000} sec before the next product...`);
            await delay(waitTime);

        } catch (error) {
            console.error(`Error loading ${item.source_url}:`, error.message);
        }
    }

    console.log("\n=== CRAWLING COMPLETED ===");
    await browser.close();
    process.exit(0);
}

runTest();