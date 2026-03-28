import puppeteerExtra from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import * as cheerio from "cheerio";
import pool from './db.js';
import path from 'path';
import { pathToFileURL } from 'node:url';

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
        await page.mouse.move(getRandomInt(0, viewport.width), getRandomInt(0, viewport.height), { steps: getRandomInt(10, 20) });
    } catch (e) { }
}

export async function runProductDetailsScraper(taskId, logAndUpdateStatus) {
    logAndUpdateStatus(`[PDP_SCRAPER] Starting product pages scraper...`);

    let siteConfig;
    try {
        const absoluteConfigPath = path.resolve(process.cwd(), 'configs', 'alibaba1688_pdp.config.js');
        const configModule = await import(pathToFileURL(absoluteConfigPath).href);
        siteConfig = configModule.alibaba1688PdpConfig;
    } catch (error) {
        logAndUpdateStatus(`[PDP_SCRAPER] Config load error: ${error.message}`, 'failed', 'error');
        return { itemsExtracted: 0, itemsSaved: 0 };
    }

    let targetProducts = [];
    try {
        const query = `
            SELECT id, site_id, source_item_id, source_url, title_original 
            FROM showcase_products 
            WHERE site_id = (SELECT id FROM sites WHERE name = '1688' LIMIT 1)
              AND id NOT IN (SELECT showcase_product_id FROM product_details)
            LIMIT 50;
        `;
        const result = await pool.query(query);
        targetProducts = result.rows;

        logAndUpdateStatus(`[PDP_SCRAPER] Found ${targetProducts.length} products to process.`);
        if (targetProducts.length === 0) return { itemsExtracted: 0, itemsSaved: 0 };
    } catch (error) {
        logAndUpdateStatus(`[PDP_SCRAPER] DB Error: ${error.message}`, 'failed', 'error');
        return { itemsExtracted: 0, itemsSaved: 0 };
    }

    if (siteConfig.useStealthPlugin && !puppeteerExtra.plugins.some(p => p.name === 'stealth')) {
        puppeteerExtra.use(StealthPlugin());
    }
    const browser = await puppeteerExtra.launch(siteConfig.puppeteerLaunchOptions);
    logAndUpdateStatus(`[PDP_SCRAPER] Browser launched.`);

    let itemsSaved = 0;

    for (let i = 0; i < targetProducts.length; i++) {
        const product = targetProducts[i];
        logAndUpdateStatus(`Processing product [${i + 1}/${targetProducts.length}]: ${product.source_item_id}`);

        let page = null;
        try {
            page = await browser.newPage();
            await page.evaluateOnNewDocument(siteConfig.pageConfig.onNewDocumentScript);
            await page.setUserAgent(siteConfig.pageConfig.getRandomCustomUA());
            await page.setViewport(siteConfig.pageConfig.viewport);

            await page.goto(product.source_url, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await delay(3000);

            let needsCaptchaSolve = true;
            while (needsCaptchaSolve) {
                if (page.isClosed()) break;

                const isCaptcha = await page.evaluate(() => {
                    const hasOverlay = !!document.querySelector('.J_MIDDLEWARE_FRAME_WIDGET');
                    const hasIframePunish = !!document.querySelector('iframe[src*="punish"], iframe[src*="baxia"]');
                    const hasBaxiaPunish = !!document.getElementById('baxia-punish');
                    const hasNcVerifyForm = !!document.getElementById('nc-verify-form');

                    const hasLoginForm = !!document.getElementById('login-form') || !!document.querySelector('.login-content');

                    const url = window.location.href;
                    const urlIsCaptcha = url.includes('sec.1688.com')
                        || url.includes('login.1688.com')
                        || url.includes('pass.1688.com')
                        || url.includes('login.taobao.com');

                    return hasOverlay || hasIframePunish || hasBaxiaPunish || hasNcVerifyForm || hasLoginForm || urlIsCaptcha;
                });

                if (isCaptcha) {
                    logAndUpdateStatus('\n(Captcha or Login detected)! Check the server console.', 'running', 'warn');

                    await promptForEnter('COMPLETE AUTHORIZATION / CAPTCHA IN THE BROWSER AND PRESS ENTER IN THIS WINDOW...');

                    logAndUpdateStatus('Checking page state...');
                    await delay(3000);
                } else {
                    needsCaptchaSolve = false;
                }
            }

            if (page.isClosed()) continue;

            await randomMouseMove(page);
            await page.evaluate(() => window.scrollBy(0, 500));
            await delay(getRandomInt(1000, 2500));

            const html = await page.content();
            const $ = cheerio.load(html);

            const extractedData = siteConfig.extractProductData($, html, page.url());

            if (extractedData.raw_init_data || extractedData.gallery_image_urls.length > 0) {
                const insertQuery = `
                    INSERT INTO product_details (showcase_product_id, site_id, source_item_id, title_full, gallery_image_urls, package_weight_kg, price_range_string, raw_init_data, updated_at) 
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                    ON CONFLICT (site_id, source_item_id) DO UPDATE SET title_full = EXCLUDED.title_full, gallery_image_urls = EXCLUDED.gallery_image_urls, package_weight_kg = EXCLUDED.package_weight_kg, price_range_string = EXCLUDED.price_range_string, raw_init_data = EXCLUDED.raw_init_data, updated_at = NOW();
                `;

                await pool.query(insertQuery, [product.id, product.site_id, product.source_item_id, extractedData.title_full, extractedData.gallery_image_urls, extractedData.package_weight_kg, extractedData.price_range_string, extractedData.raw_init_data]);

                itemsSaved++;
                logAndUpdateStatus(`Product saved. Images: ${extractedData.gallery_image_urls.length}`);
            } else {
                logAndUpdateStatus(`No data for ${product.source_item_id}.`, null, 'warn');
            }
        } catch (error) {
            logAndUpdateStatus(`Parsing error ${product.source_url}: ${error.message}`, null, 'error');
        } finally {
            if (page && !page.isClosed()) await page.close();
        }

        const waitTime = getRandomInt(6000, 15000);
        logAndUpdateStatus(`Pause ${waitTime / 1000} sec before the next one...`);
        await delay(waitTime);
    }

    if (browser) await browser.close();
    return { itemsExtracted: targetProducts.length, itemsSaved };
}