import UserAgent from 'user-agents';
import * as cheerio from "cheerio";
import path from 'node:path';
import fs from 'node:fs/promises';

const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const promptForEnter = (message) => {
    return new Promise(resolve => {
        import('node:readline').then(rlModule => {
            const rl = rlModule.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(message, (answer) => {
                rl.close();
                resolve(answer);
            });
        }).catch(err => {
            console.log(message);
            setTimeout(() => resolve('simulated'), 3000);
        });
    });
};
export const alibaba1688Config = {
    siteIdentifier: "alibaba1688_catalog",
    baseUrl: "https://www.1688.com/",
    _manualSetupCompletedForThisRun: false,

    scrapingStrategy: 'singleTopic',

    inPageTabs: {
        enabled: true,
        tabSelector: '.category-list-scroll .category-item .cateName',
        delayAfterClickMs: 3500, 
    },

    infiniteScroll: {
        enabled: true,
        scrollStep: 700,      
        scrollPauseMs: 1500,     
        maxScrolls: 150,       
        unchangedLimit: 4,   
    },


    puppeteerLaunchOptions: {
        headless: false,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-blink-features=AutomationControlled',
            '--window-size=1280,800',
        ],
        ignoreHTTPSErrors: true,
        userDataDir: path.join(process.cwd(), 'puppeteer_profiles', 'alibaba1688_profile'),
    }, useStealthPlugin: true,

    pageConfig: {
        getRandomCustomUA: () => new UserAgent({ deviceCategory: 'desktop', platform: 'Win32' }).toString(),
        extraHTTPHeaders: {
            'Accept-Language': 'zh-CN,zh;q=0.9,ru;q=0.8,en;q=0.7',
        },
        viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
        getRandomNavigationTimeout: () => 60000,
        waitUntilCondition: 'domcontentloaded',
        onNewDocumentScript: `() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); }`
    },

    debugSettings: {
        enableScreenshots: true,
        screenshotOnError: true,
        screenshotFullPage: true,
        screenshotsPath: 'debug_output/screenshots_alibaba1688',
        enableHtmlCache: true,
        htmlCachePath: 'debug_output/html_cache_alibaba1688',
    },

    threadPageSettings: {
        itemContainerSelector: ".offer-card-container",
        threadPagination: { maxPagesToScrape: 1 }
    },

    extractPageData: function ($, currentPageFullUrl, currentTabName = 'Main') {
        const itemsToSave = [];
        const { itemContainerSelector } = this.threadPageSettings;

        $(itemContainerSelector).each((index, element) => {
            const $card = $(element);

            const title = $card.find('.offer-title').text().trim();

            let rawImgUrl = $card.find('img.main-img').attr('src') || '';
            let cleanImgUrl = rawImgUrl;
            if (rawImgUrl.includes('.jpg_')) {
                cleanImgUrl = rawImgUrl.split('.jpg_')[0] + '.jpg';
            }

            const priceInt = $card.find('.price-wrap .number').text().trim();
            const priceDec = $card.find('.price-wrap .symbol').eq(1).text().trim() || '';
            const fullPrice = priceInt ? `${priceInt}${priceDec}` : 'Price not found';

            const shopName = $card.find('.company-name').text().trim();

            const rawData = $card.attr('data-aplus-report') || '';
            const idMatch = rawData.match(/offerId@(\d+)/);
            const offerId = idMatch ? idMatch[1] : null;

            const productUrl = offerId ? `https://detail.1688.com/offer/${offerId}.html` : null;

            if (title && productUrl) {
                const parsedPrice = fullPrice !== 'Price not found'
                    ? parseFloat(fullPrice.replace(/[^\d.]/g, '')) || null
                    : null;

                itemsToSave.push({
                    db_source_item_id: offerId,
                    db_source_url: productUrl,
                    db_title_original: title,
                    db_price_cny: parsedPrice,
                    db_main_image_url: cleanImgUrl || null,
                    db_shop_name: shopName || null,
                    db_category_name: currentTabName || null,
                });
            }
        });

        console.log(`[Scraper] Successfully extracted ${itemsToSave.length} products from category "${currentTabName}".`);
        return itemsToSave;
    },

    preScrapeAction: async function (page, contextOrInitialUrl) {
        if (this._manualSetupCompletedForThisRun) return;

        console.log("\n" + "=".repeat(70));
        console.log(`STARTING MANUAL SETUP FOR ALIBABA1688.COM`);
        console.log("=".repeat(70));

        await page.goto(this.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

        console.log(`1. In the opened browser, LOGIN to Alibaba1688 (via QR code or password).`);
        console.log(`2. If a security slider appears - pass it.`);
        console.log(`3. Make sure you see your profile on the main page.`);
        console.log("=".repeat(70));

        await promptForEnter("FINISHED LOGIN? Press ENTER here to start data collection...");

        this._manualSetupCompletedForThisRun = true;
        console.log(`[CONFIG] Let's start scraping!`);
        await delay(2000);
    },

    antiScrapingMeasures: {
        challengeHandling: 'manual',
        challengeIndicators: [
            { type: 'urlContains', value: 'login.1688.com' },
            { type: 'urlContains', value: 'login.taobao.com' },
            { type: 'urlContains', value: 'sec.taobao.com' },
            { type: 'urlContains', value: 'pass.1688.com' },
            { type: 'titleContains', value: '验证码' }, 
            { type: 'titleContains', value: '登录' },    
            { type: 'selectorExists', value: '#nc_1_n1z' }
        ]
    },

    handleManualChallenge: async function (page, detectedProblem) {
        console.warn(`[ALARM] Caught by Alibaba protection: ${detectedProblem}`);
        await promptForEnter(`[1688 CAPTCHA] Solve the issue in the browser (pass the slider) and press ENTER...`);
        return true;
    },

    humanLikeBehavior: {
        enabled: true,
        randomScrolling: { enabled: true, scrollCountMin: 3, scrollCountMax: 6, scrollDelayMinMs: 500, scrollDelayMaxMs: 1500 },
        randomMouseMovement: { enabled: true, movementsPerPageMin: 2, movementsPerPageMax: 5 },
    },
};