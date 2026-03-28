import puppeteerExtra from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import * as cheerio from "cheerio";
import UserAgent from 'user-agents';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const getRandomInt = (min, max) => {
    min = Math.ceil(min);
    max = Math.floor(max);
    return Math.floor(Math.random() * (max - min + 1)) + min;
};


export async function scrapeCategoryForThreadUrls(siteConfig, initialCategoryUrl, browserInstanceForCatalog, logAndUpdateStatus, maxPagesToScrapeUpTo, startCategoryPageFromUser = 1) {
    logAndUpdateStatus(`CATEGORY_SCRAPER: Initializing. User requested start page: ${startCategoryPageFromUser}, Max page number to scrape up to: ${maxPagesToScrapeUpTo}`);
    console.log(`startCategoryPageFromUser ${startCategoryPageFromUser}`);

    let browser = browserInstanceForCatalog;
    let closeBrowserInternally = false;
    const collectedThreadUrls = new Set();

    try {
        if (browser &&
            typeof browser.newPage === 'function' &&
            typeof browser.isConnected === 'function' &&
            browser.isConnected()) {
            logAndUpdateStatus("CATEGORY_SCRAPER: Using provided, connected browser instance.");
        } else {
            if (browser) {
                logAndUpdateStatus("CATEGORY_SCRAPER: Launching a new browser instance for task.", null, 'warn');
            } else {
                logAndUpdateStatus("CATEGORY_SCRAPER: No browser instance provided, launching new one.");
            }

            const isStealthPluginLoaded = puppeteerExtra.plugins.some(p => p.name === 'stealth');
            if (siteConfig.useStealthPlugin && !isStealthPluginLoaded) {
                try {
                    puppeteerExtra.use(StealthPlugin());
                } catch (e) {
                    if (!e.message.includes("Can't register a plugin that has already been registered")) {
                        throw e;
                    } else {
                        logAndUpdateStatus("CATEGORY_SCRAPER: Stealth plugin already registered, continuing.");
                    }
                }
            }
            browser = await puppeteerExtra.launch(siteConfig.puppeteerLaunchOptions || {});
            closeBrowserInternally = true;

            browser.once('disconnected', () => {
                logAndUpdateStatus('CATEGORY_SCRAPER: Internally launched browser disconnected!', null, 'error');
            });
            logAndUpdateStatus('CATEGORY_SCRAPER: New browser instance launched for this task.');
        }

        const catSettings = siteConfig.categoryPageSettings;
        const catPaginConf = catSettings.categoryPagination;

        let currentCategoryPageNum;
        let nextCategoryPageToScrape;

        const catPageLimits = maxPagesToScrapeUpTo ?? catPaginConf?.maxPagesToScrape ?? 1;
        logAndUpdateStatus(`CATEGORY_SCRAPER: Effective max page number to scrape up to: ${catPageLimits}`);

        let totalPagesInCatalog;
        if (startCategoryPageFromUser > 1) {
            totalPagesInCatalog = Math.max(startCategoryPageFromUser, catPageLimits);
            logAndUpdateStatus(`CATEGORY_SCRAPER: Initial totalPagesInCatalog estimate (due to startPage > 1): ${totalPagesInCatalog}`);
        } else {
            totalPagesInCatalog = catPageLimits > 0 ? catPageLimits : 1;
        }
        let catalogPaginationDetermined = false;

        const visitedCategoryPages = new Set();

        let baseCategoryUrlForPatternConstruction;
        try {
            const tempUrl = new URL(initialCategoryUrl, siteConfig.baseUrl);
            baseCategoryUrlForPatternConstruction = new URL(tempUrl.pathname.replace(/\/page-\d+(\/)?$/, ''), tempUrl.origin).href;
            if (tempUrl.pathname.endsWith('/') && !baseCategoryUrlForPatternConstruction.endsWith('/')) {
                baseCategoryUrlForPatternConstruction += '/';
            } else if (!tempUrl.pathname.endsWith('/') && baseCategoryUrlForPatternConstruction.endsWith('/') && !baseCategoryUrlForPatternConstruction.endsWith(tempUrl.pathname)) {
                if (tempUrl.pathname !== '/') {
                    baseCategoryUrlForPatternConstruction = baseCategoryUrlForPatternConstruction.slice(0, -1);
                }
            }
        } catch (e) {
            logAndUpdateStatus(`CATEGORY_SCRAPER: Invalid initialCategoryUrl ${initialCategoryUrl} or baseUrl ${siteConfig.baseUrl}: ${e.message}`, null, 'error');
            throw e;
        }
        logAndUpdateStatus(`CATEGORY_SCRAPER: Base category URL for pattern construction: ${baseCategoryUrlForPatternConstruction}`);

        if (startCategoryPageFromUser > 1) {
            logAndUpdateStatus(`CATEGORY_SCRAPER: User requested to start from page ${startCategoryPageFromUser}.`);
            if (startCategoryPageFromUser > catPageLimits) {
                logAndUpdateStatus(`CATEGORY_SCRAPER: Requested start page ${startCategoryPageFromUser} is greater than max page limit ${catPageLimits}. No pages will be scraped.`, null, 'warn');
                currentCategoryPageNum = startCategoryPageFromUser;
                nextCategoryPageToScrape = null;
            } else if (catPaginConf?.pageUrlPattern) {
                let pageSuffix = catPaginConf.pageUrlPattern.replace("{pageNum}", String(startCategoryPageFromUser));
                let tempBase = baseCategoryUrlForPatternConstruction.endsWith('/') ? baseCategoryUrlForPatternConstruction : baseCategoryUrlForPatternConstruction + '/';
                if (pageSuffix.startsWith('/')) pageSuffix = pageSuffix.substring(1);

                nextCategoryPageToScrape = tempBase + pageSuffix;
                currentCategoryPageNum = startCategoryPageFromUser;
                logAndUpdateStatus(`CATEGORY_SCRAPER: Will start scrape from page ${currentCategoryPageNum} using pattern. URL: ${nextCategoryPageToScrape}`);
            } else {
                logAndUpdateStatus(`CATEGORY_SCRAPER: Cannot jump directly to page ${startCategoryPageFromUser} without 'pageUrlPattern'. Will attempt to reach it sequentially. Data collection will begin from page ${startCategoryPageFromUser}.`, null, 'warn');
                nextCategoryPageToScrape = initialCategoryUrl;
                currentCategoryPageNum = 1;
            }
        } else {
            nextCategoryPageToScrape = initialCategoryUrl;
            currentCategoryPageNum = 1;
            logAndUpdateStatus(`CATEGORY_SCRAPER: Will start scrape from page 1. URL: ${nextCategoryPageToScrape}`);
        }

        while (nextCategoryPageToScrape && currentCategoryPageNum <= totalPagesInCatalog && currentCategoryPageNum <= catPageLimits) {
            if (visitedCategoryPages.has(nextCategoryPageToScrape)) {
                logAndUpdateStatus(`CATEGORY_SCRAPER: Already visited ${nextCategoryPageToScrape}, breaking loop.`, null, 'warn');
                break;
            }
            visitedCategoryPages.add(nextCategoryPageToScrape);
            logAndUpdateStatus(`CATEGORY_SCRAPER: Processing Page ${currentCategoryPageNum} of ~${totalPagesInCatalog} (Limit: ${catPageLimits}). URL: ${nextCategoryPageToScrape}`);
            let page;
            try {
                if (!browser || typeof browser.isConnected !== 'function' || !browser.isConnected()) {
                    logAndUpdateStatus('CATEGORY_SCRAPER: Browser disconnected before creating new page. Halting.', null, 'error');
                    throw new Error('Browser disconnected');
                }
                page = await browser.newPage();

                if (typeof siteConfig.pageConfig.onNewDocumentScript === 'string') await page.evaluateOnNewDocument(siteConfig.pageConfig.onNewDocumentScript);

                const userAgentInstance = new UserAgent();
                const userAgent = typeof siteConfig.pageConfig.getRandomCustomUA === 'function'
                    ? siteConfig.pageConfig.getRandomCustomUA()
                    : userAgentInstance.toString();
                await page.setUserAgent(userAgent);

                if (siteConfig.pageConfig.extraHTTPHeaders) await page.setExtraHTTPHeaders(siteConfig.pageConfig.extraHTTPHeaders);
                if (siteConfig.pageConfig.viewport) await page.setViewport(siteConfig.pageConfig.viewport);

                const navigationTimeout = typeof siteConfig.pageConfig.getRandomNavigationTimeout === 'function'
                    ? siteConfig.pageConfig.getRandomNavigationTimeout()
                    : 60000;

                if (typeof siteConfig.preScrapeAction === 'function') {
                    await siteConfig.preScrapeAction.call(siteConfig, page, 'categoryPage');
                }

                await page.goto(nextCategoryPageToScrape, { waitUntil: siteConfig.pageConfig.waitUntilCondition || 'networkidle2', timeout: navigationTimeout });
                logAndUpdateStatus(`CATEGORY_SCRAPER: Page loaded: ${page.url()}`);

                const html = await page.content();
                const $ = cheerio.load(html);

                if (!catalogPaginationDetermined && catPaginConf?.type === 'numberedPagesWithLast' && catPaginConf?.lastPageNumberSelector) {
                    const lastPageText = $(catPaginConf.lastPageNumberSelector).last().text().trim();
                    const foundLastPageNum = parseInt(lastPageText, 10);
                    if (!isNaN(foundLastPageNum) && foundLastPageNum > 0) {
                        totalPagesInCatalog = foundLastPageNum;
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Actual total pages in catalog determined: ${totalPagesInCatalog}`);
                    } else {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Last page selector ('${catPaginConf.lastPageNumberSelector}') returned invalid number ('${lastPageText}').`, null, 'warn');
                    }
                    catalogPaginationDetermined = true;
                } else if (!catalogPaginationDetermined) {
                    logAndUpdateStatus(`CATEGORY_SCRAPER: No config/selector to determine total pages. Relying on estimate/limits.`);
                    catalogPaginationDetermined = true;
                }

                if (currentCategoryPageNum >= startCategoryPageFromUser) {
                    const foundOnPageCountBefore = collectedThreadUrls.size;
                    $(catSettings.threadLinkSelector).each((i, el) => {
                        const href = $(el).attr('href');
                        if (href) {
                            try {
                                collectedThreadUrls.add(new URL(href, siteConfig.baseUrl).href);
                            } catch (urlError) {
                                logAndUpdateStatus(`CATEGORY_SCRAPER: Invalid thread URL "${href}" on ${page.url()}: ${urlError.message}`, null, 'warn');
                            }
                        }
                    });
                    logAndUpdateStatus(`CATEGORY_SCRAPER: (Page ${currentCategoryPageNum}) Found ${collectedThreadUrls.size - foundOnPageCountBefore} new URLs. Total unique: ${collectedThreadUrls.size}`);
                } else {
                    logAndUpdateStatus(`CATEGORY_SCRAPER: (Page ${currentCategoryPageNum}) Processed, skipping URL collection (waiting for ${startCategoryPageFromUser}).`);
                }

                nextCategoryPageToScrape = null;
                const nextPageNumberToTry = currentCategoryPageNum + 1;

                if (nextPageNumberToTry <= totalPagesInCatalog && nextPageNumberToTry <= catPageLimits) {
                    if (catPaginConf?.pageUrlPattern) {
                        let pageSuffix = catPaginConf.pageUrlPattern.replace("{pageNum}", String(nextPageNumberToTry));
                        let tempBase = baseCategoryUrlForPatternConstruction.endsWith('/') ? baseCategoryUrlForPatternConstruction : baseCategoryUrlForPatternConstruction + '/';
                        if (pageSuffix.startsWith('/')) pageSuffix = pageSuffix.substring(1);
                        nextCategoryPageToScrape = tempBase + pageSuffix;
                    } else if (catPaginConf?.type === 'nextButton' && catPaginConf?.nextPageSelector) {
                        const nextPageLink = $(catPaginConf.nextPageSelector).attr('href');
                        if (nextPageLink) {
                            try {
                                nextCategoryPageToScrape = new URL(nextPageLink, siteConfig.baseUrl).href;
                            } catch (urlError) {
                                logAndUpdateStatus(`CATEGORY_SCRAPER: Invalid next page URL "${nextPageLink}" on ${page.url()}: ${urlError.message}`, null, 'warn');
                            }
                        } else {
                            logAndUpdateStatus(`CATEGORY_SCRAPER: Next page selector "${catPaginConf.nextPageSelector}" not found on ${page.url()}. Ending.`, null, 'warn');
                        }
                    } else {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: No method to find next page. Ending. Current: ${currentCategoryPageNum}`);
                    }
                } else {
                    if (nextPageNumberToTry > totalPagesInCatalog && nextPageNumberToTry <= catPageLimits) {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Reached end of site pagination (${totalPagesInCatalog}).`);
                    } else if (nextPageNumberToTry > catPageLimits) {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Reached user page limit (${catPageLimits}).`);
                    } else {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Reached end of pagination/limit. Current: ${currentCategoryPageNum}, Total: ${totalPagesInCatalog}, Limit: ${catPageLimits}.`);
                    }
                }

            } catch (e) {
                logAndUpdateStatus(`CATEGORY_SCRAPER: Error on catalog page (URL: ${nextCategoryPageToScrape || initialCategoryUrl}, logical page: ${currentCategoryPageNum}): ${e.message}`, null, 'error');
                if (e.message === 'Browser disconnected') {
                    nextCategoryPageToScrape = null;
                    logAndUpdateStatus(`CATEGORY_SCRAPER: Halting due to browser disconnection.`, null, 'error');
                } else {
                    nextCategoryPageToScrape = null;
                    logAndUpdateStatus(`CATEGORY_SCRAPER: Halting category scraping due to page error.`, null, 'error');
                }
            } finally {
                if (page && !page.isClosed()) {
                    try { await page.close(); } catch (closeError) {
                        logAndUpdateStatus(`CATEGORY_SCRAPER: Error closing page: ${closeError.message}`, null, 'warn');
                    }
                }
            }

            if (nextCategoryPageToScrape) {
                const delayMs = getRandomInt(siteConfig.commonDelays?.minDelayMs || 2000, siteConfig.commonDelays?.maxDelayMs || 5000);
                logAndUpdateStatus(`CATEGORY_SCRAPER: Pausing ${delayMs / 1000}s before page ${currentCategoryPageNum + 1}.`);
                await delay(delayMs);
            }
            currentCategoryPageNum++;
        }
        logAndUpdateStatus(`CATEGORY_SCRAPER: Finished collecting thread URLs. Found ${collectedThreadUrls.size} unique URLs after processing up to page ${currentCategoryPageNum - 1}.`);
        return Array.from(collectedThreadUrls);

    } catch (error) {
        logAndUpdateStatus(`CATEGORY_SCRAPER: Critical error: ${error.message}`, null, 'error');
        console.error("CATEGORY_SCRAPER Full Error Stack:", error);
        throw error;
    } finally {
        if (browser && closeBrowserInternally && typeof browser.isConnected === 'function' && browser.isConnected()) {
            try {
                await browser.close();
                logAndUpdateStatus('CATEGORY_SCRAPER: Internally launched browser instance closed.');
            } catch (closeError) {
                logAndUpdateStatus(`CATEGORY_SCRAPER: Error closing internally launched browser: ${closeError.message}`, null, 'warn');
            }
        } else if (browser && closeBrowserInternally && (typeof browser.isConnected !== 'function' || !browser.isConnected())) {
            logAndUpdateStatus('CATEGORY_SCRAPER: Internally launched browser was already disconnected. No explicit close needed or possible.', null, 'info');
        }
    }
}