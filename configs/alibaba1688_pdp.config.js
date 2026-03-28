import UserAgent from 'user-agents';
import path from 'path';

export const alibaba1688PdpConfig = {
    siteIdentifier: "alibaba1688_pdp",
    baseUrl: "https://www.1688.com/",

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
    },
    
    useStealthPlugin: true,

    pageConfig: {
        getRandomCustomUA: () => new UserAgent({ deviceCategory: 'desktop', platform: 'Win32' }).toString(),
        extraHTTPHeaders: {
            'Accept-Language': 'zh-CN,zh;q=0.9,ru;q=0.8,en;q=0.7',
        },
        viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
        waitUntilCondition: 'domcontentloaded',
        onNewDocumentScript: `() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); }`
    },

    extractProductData: function ($, html, pageUrl) {
        const result = {
            title_full: null,
            gallery_image_urls: [],
            price_range_string: null,
            package_weight_kg: null,
            raw_init_data: null
        };

        const initDataMatch = html.match(/window\.__INIT_DATA__\s*=\s*({[\s\S]*?})<\/script>/);
        if (initDataMatch && initDataMatch[1]) {
            try {
                const parsedData = JSON.parse(initDataMatch[1]);
                result.raw_init_data = parsedData; 
                
                if (parsedData?.globalData?.tempModel?.offerName) {
                    result.title_full = parsedData.globalData.tempModel.offerName;
                }
            } catch (e) {
                console.warn(`[PDP Config] Failed to parse __INIT_DATA__: ${e.message}`);
            }
        }

        if (!result.title_full) {
            result.title_full = $('.title-text').text().trim() || $('h1').text().trim();
        }

        $('.od-gallery-list .preview-img').each((i, el) => {
            let src = $(el).attr('src');
            if (src) {
                src = src.replace(/\.jpg_\.webp$/, '.jpg');
                if (src.startsWith('//')) src = 'https:' + src;
                result.gallery_image_urls.push(src);
            }
        });

        const firstWeightText = $('.offer-pack-info-list table tbody tr:first-child td:last-child').text().trim();
        if (firstWeightText) {
            const weightGrams = parseFloat(firstWeightText);
            if (!isNaN(weightGrams)) {
                result.package_weight_kg = weightGrams / 1000;
            }
        }

        result.price_range_string = $('.price-text').first().text().trim() || null;

        return result;
    }
};