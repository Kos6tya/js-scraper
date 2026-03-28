import puppeteerExtra from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import * as cheerio from "cheerio";
import fs from 'fs/promises';
import path from 'path';
import UserAgent from 'user-agents';
import { pathToFileURL } from 'node:url';
import pool from './db.js';
import { updateTask } from "./taskManager.js";
import { console } from "node:inspector";

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const getRandomInt = (min, max) => {
    min = Math.ceil(min);
    max = Math.floor(max);
    return Math.floor(Math.random() * (max - min + 1)) + min;
};

async function randomScroll(page) {
    if (page.isClosed()) return;
    try {
        const viewportHeight = page.viewport()?.height || 600;
        const scrollAmount = getRandomInt(100, Math.floor(viewportHeight * 0.8));
        const direction = Math.random() < 0.5 ? -1 : 1;
        await page.evaluate((amount, dir) => {
            window.scrollBy(0, amount * dir);
        }, scrollAmount, direction);
        console.log(`[Scraper/Humanize] Scrolled by ${scrollAmount * direction}px`);
    } catch (e) { console.warn(`[Scraper/Humanize] Error during scroll: ${e.message}`); }
}

async function randomMouseMove(page) {
    if (page.isClosed()) return;
    try {
        const viewport = page.viewport();
        if (!viewport) return;
        const targetX = getRandomInt(0, viewport.width);
        const targetY = getRandomInt(0, viewport.height);
        await page.mouse.move(targetX, targetY, { steps: getRandomInt(5, 15) });
        console.log(`[Scraper/Humanize] Mouse moved to ${targetX},${targetY}`);
    } catch (e) {
        console.warn(`[Scraper/Humanize] Error during mouse move: ${e.message}`);
    }
}
async function ensureDirectory(dirPath) {
    try {
        await fs.mkdir(dirPath, { recursive: true });
    } catch (error) {
        if (error.code !== 'EEXIST') {
            console.error(`Could not create directory: ${dirPath}`, error);
            throw error;
        }
    }
}

function generateFilePaths(basePath, siteIdentifier, pageIdentifier, type) {
    const timestamp = new Date().toISOString().replace(/:/g, '-').replace(/\./g, '_');
    const filenameBase = `${siteIdentifier}_${pageIdentifier.replace(/[^a-zA-Z0-9_-]/g, '_')}_${type}_${timestamp}`;
    const safeFilename = filenameBase.substring(0, 200);

    if (type === 'screenshot') return path.join(basePath, `${safeFilename}.png`);
    if (type === 'html') return path.join(basePath, `${safeFilename}.html`);
    return path.join(basePath, `${safeFilename}.log`);
}

export async function runSingleSiteScraper(siteId, targetThreadUrls, taskId, siteInfo, categoryIdForDb, maxForumPages, logAndUpdateStatus) {
    logAndUpdateStatus(`THREAD_SCRAPER: Initializing. User requested scrap to max of ${maxForumPages}`);

    logAndUpdateStatus(`Scrape up to page ${maxForumPages}`);
    console.log(`Scrape up to page ${maxForumPages}`);


    logAndUpdateStatus(`Thread scraper received task for site ID ${siteId}. Processing ${targetThreadUrls.length} thread(s).`);
    if (targetThreadUrls.length > 0) {
        console.log(`[Scraper] First thread URL for this batch: ${targetThreadUrls[0]}`);
    } else {
        logAndUpdateStatus('No thread URLs provided to scrape for this batch.', 'completed_no_data');
        return { siteId, siteName: siteInfo.name, status: 'completed_no_data', itemsExtracted: 0, itemsSaved: 0 };
    }


    const totalThreadsToProcess = targetThreadUrls.length;
    logAndUpdateStatus(`Thread scraper received task for site ID ${siteId}. Processing ${totalThreadsToProcess} thread(s).`);
    let threadCounter = 0;

    let siteConfig;
    try {
        const absoluteConfigPath = path.resolve(process.cwd(), 'configs', siteInfo.config_file);
        const configFileURL = pathToFileURL(absoluteConfigPath).href;
        const configModule = await import(configFileURL);

        let baseName = siteInfo.config_file.replace(/\.config\.js$/, '');
        let expectedConfigName;

        if (baseName === '2crd') {
            expectedConfigName = 'twoCrdConfig';
        } else if (baseName.match(/^\d/)) {
            logAndUpdateStatus(`Config file name ${siteInfo.config_file} starts with a digit. Check export name mapping.`, null, 'warn');
            expectedConfigName = `${baseName}Config`;
        } else {
            expectedConfigName = `${baseName}Config`;
        }
        siteConfig = configModule[expectedConfigName];

        if (!siteConfig) throw new Error(`Config object "${expectedConfigName}" not found in ${siteInfo.config_file}. Available: ${Object.keys(configModule)}`);
        logAndUpdateStatus(`Successfully loaded configuration for ${siteConfig.siteIdentifier}`);
    } catch (configError) {
        logAndUpdateStatus(`Error loading configuration: ${configError.message}`, 'failed', 'error');
        throw configError;
    }

    let browser = null;
    const allScrapedItemsForThisRun = [];
    let totalItemsExtractedOverall = 0;
    let totalItemsSavedOverall = 0;

    try {
        if (siteConfig.useStealthPlugin && !puppeteerExtra.plugins.some(p => p.name === 'stealth')) {
            puppeteerExtra.use(StealthPlugin());
        }
        browser = await puppeteerExtra.launch(siteConfig.puppeteerLaunchOptions || {});
        logAndUpdateStatus(`(ThreadScraper) Puppeteer launched (Version: ${await browser.version()}). PID: ${browser.process().pid}`);

        if (typeof siteConfig.preScrapeAction === 'function') {
            const pageForPreScrape = await browser.newPage();
            try {
                const urlForPreScrapeInfo = targetThreadUrls.length > 0 ? targetThreadUrls[0] : siteConfig.baseUrl;
                await siteConfig.preScrapeAction.call(siteConfig, pageForPreScrape, urlForPreScrapeInfo);
            } catch (e) {
                logAndUpdateStatus(`Error during initial preScrapeAction in ThreadScraper: ${e.message}`, null, 'error');
            } finally {
                if (pageForPreScrape && !pageForPreScrape.isClosed()) await pageForPreScrape.close();
            }
        }



        for (const currentSingleThreadUrl of targetThreadUrls) {
            const itemsScrapedFromCurrentThread = [];
            let itemsExtractedThisThread = 0;
            threadCounter++;

            let baseThreadUrlForPaging;
            try {
                const tempUrl = new URL(currentSingleThreadUrl, siteConfig.baseUrl);
                const searchParams = new URLSearchParams(tempUrl.search);
                searchParams.delete('page');

                baseThreadUrlForPaging = `${tempUrl.origin}${tempUrl.pathname}`;
                const paramsString = searchParams.toString();
                if (paramsString) {
                    baseThreadUrlForPaging += `?${paramsString}`;
                }
            } catch (e) {
                logAndUpdateStatus(`Invalid thread URL format: ${currentSingleThreadUrl}. Skipping. Error: ${e.message}`, null, 'error');
                continue;
            }

            logAndUpdateStatus(`Processing Thread ${threadCounter}/${totalThreadsToProcess}: ${baseThreadUrlForPaging}`);

            let currentPageNum = 1;
            let totalPagesInThread = 1;
            let threadPaginationDetermined = false;
            const visitedThreadPageUrls = new Set();

            const threadPaginConf = siteConfig.threadPageSettings?.threadPagination;
            if (!threadPaginConf) {
                logAndUpdateStatus(`Thread pagination config not found for ${siteConfig.siteIdentifier}. Assuming 1 page for thread ${baseThreadUrlForPaging}.`, null, 'warn');
                totalPagesInThread = 1;
                threadPaginationDetermined = true;
            }

            const maxPagesToScrapeThread = maxForumPages ?? threadPaginConf?.maxPagesToScrape ?? 1;
            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Max pages to scrape for THIS thread (maxPagesToScrapeThread): ${maxPagesToScrapeThread}. (Source: maxForumPages=${maxForumPages}, config.maxPagesToScrape=${threadPaginConf?.maxPagesToScrape})`);

            while (currentPageNum <= totalPagesInThread && currentPageNum <= maxPagesToScrapeThread) {
                logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Loop Check: currentPageNum=${currentPageNum}, totalPagesInThread=${totalPagesInThread}, maxPagesToScrapeThread=${maxPagesToScrapeThread}`);
                let urlToScrapePage;
                if (currentPageNum === 1) {
                    urlToScrapePage = baseThreadUrlForPaging;
                    logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Page 1: URL to scrape is baseThreadUrlForPaging: ${urlToScrapePage}`);
                } else if (threadPaginConf?.pageUrlPattern) {
                    logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Page ${currentPageNum}: Using pageUrlPattern: "${threadPaginConf.pageUrlPattern}"`);
                    let pageSuffix = threadPaginConf.pageUrlPattern.replace("{pageNum}", currentPageNum);
                    logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] pageSuffix after replace: "${pageSuffix}"`);

                    if (pageSuffix.startsWith('?') || pageSuffix.startsWith('&')) {
                        let baseForQuery = baseThreadUrlForPaging;
                        if (pageSuffix.startsWith('?')) {
                            const baseParts = baseForQuery.split('?');
                            baseForQuery = baseParts[0];
                        }
                        if ((pageSuffix.startsWith('?') || pageSuffix.startsWith('&')) && baseForQuery.endsWith('/')) {
                            baseForQuery = baseForQuery.slice(0, -1);
                        }
                        urlToScrapePage = baseForQuery + pageSuffix;
                    } else {
                        let tempBase = baseThreadUrlForPaging;
                        if (tempBase.includes('?')) {
                            const [pathPart, queryPart] = tempBase.split('?');
                            tempBase = pathPart.endsWith('/') ? pathPart : pathPart + '/';
                            if (pageSuffix.startsWith('/')) pageSuffix = pageSuffix.substring(1);
                            urlToScrapePage = tempBase + pageSuffix + '?' + queryPart;
                            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Constructed URL (path suffix with existing query): ${urlToScrapePage}`);
                        } else {
                            if (!tempBase.endsWith('/')) tempBase += '/';
                            if (pageSuffix.startsWith('/')) pageSuffix = pageSuffix.substring(1);
                            urlToScrapePage = tempBase + pageSuffix;
                            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Constructed URL (path suffix with existing query): ${urlToScrapePage}`);
                        }
                    }
                    try { urlToScrapePage = new URL(urlToScrapePage, siteConfig.baseUrl).href; }
                    catch (e) { logAndUpdateStatus(`Constructed invalid thread page URL: "${urlToScrapePage}" from base "${baseThreadUrlForPaging}" and suffix "${pageSuffix}". Stopping. Err: ${e.message}`, null, 'error'); break; }
                } else {
                    logAndUpdateStatus(`No pageUrlPattern in threadPageSettings. Stopping pagination for ${baseThreadUrlForPaging}.`, null, 'warn');
                    break;
                }

                if (visitedThreadPageUrls.has(urlToScrapePage)) {
                    logAndUpdateStatus(`Already visited thread page: ${urlToScrapePage}. Breaking loop.`, null, 'warn');
                    break;
                }
                visitedThreadPageUrls.add(urlToScrapePage);

                logAndUpdateStatus(`Scraping Thread Page ${currentPageNum} (of ~${totalPagesInThread}): ${urlToScrapePage}`);

                let page = null;
                try {
                    page = await browser.newPage();
                    if (typeof siteConfig.pageConfig.onNewDocumentScript === 'string' && siteConfig.pageConfig.onNewDocumentScript.trim()) {
                        await page.evaluateOnNewDocument(siteConfig.pageConfig.onNewDocumentScript);
                    }
                    const userAgent = typeof siteConfig.pageConfig.getRandomCustomUA === 'function' ? siteConfig.pageConfig.getRandomCustomUA() : (siteConfig.pageConfig.userAgent || new UserAgent().toString());
                    await page.setUserAgent(userAgent);
                    if (siteConfig.pageConfig.extraHTTPHeaders) await page.setExtraHTTPHeaders(siteConfig.pageConfig.extraHTTPHeaders);
                    if (siteConfig.pageConfig.viewport) await page.setViewport(siteConfig.pageConfig.viewport);
                    const navigationTimeout = typeof siteConfig.pageConfig.getRandomNavigationTimeout === 'function' ? siteConfig.pageConfig.getRandomNavigationTimeout() : 60000;

                    if (typeof siteConfig.preScrapeAction === 'function') {
                        await siteConfig.preScrapeAction.call(siteConfig, page, urlToScrapePage);
                    }

                    logAndUpdateStatus(`Navigating to: ${urlToScrapePage}`);
                    await page.goto(urlToScrapePage, {
                        waitUntil: siteConfig.pageConfig.waitUntilCondition || 'domcontentloaded',
                        timeout: navigationTimeout,
                    });
                    logAndUpdateStatus(`Page loaded: ${page.url()}`);
                    if (siteConfig.infiniteScroll?.enabled) {
                        logAndUpdateStatus(`[InfiniteScroll] Starting step-scroll to load dynamic content...`);

                        const scrollStep = siteConfig.infiniteScroll.scrollStep || 600;
                        const scrollPause = siteConfig.infiniteScroll.scrollPauseMs || 2000;
                        const maxScrolls = siteConfig.infiniteScroll.maxScrolls || 100;
                        const unchangedLimit = siteConfig.infiniteScroll.unchangedLimit || 3;

                        let scrolls = 0;
                        let unchangedCount = 0;

                        let previousHeight = await page.evaluate(() => document.body.scrollHeight);

                        while (scrolls < maxScrolls) {
                            if (page.isClosed()) break;

                            await page.evaluate((dist) => window.scrollBy(0, dist), scrollStep);

                            await delay(scrollPause);

                            if (page.isClosed()) break;

                            if (siteConfig.infiniteScroll.endTriggerSelector) {
                                const isEndFound = await page.evaluate((sel) => {
                                    const el = document.querySelector(sel);
                                    return el && window.getComputedStyle(el).display !== 'none';
                                }, siteConfig.infiniteScroll.endTriggerSelector);

                                if (isEndFound) {
                                    logAndUpdateStatus(`[InfiniteScroll] Found end trigger element. Stopping scroll.`);
                                    break;
                                }
                            }

                            let newHeight = await page.evaluate(() => document.body.scrollHeight);

                            if (newHeight === previousHeight) {
                                unchangedCount++;
                                if (unchangedCount >= unchangedLimit) {
                                    logAndUpdateStatus(`[InfiniteScroll] Reached bottom of the page. Total scrolls: ${scrolls}`);
                                    break;
                                }
                            } else {
                                unchangedCount = 0;
                                previousHeight = newHeight;
                            }

                            scrolls++;
                            if (scrolls % 5 === 0) {
                                logAndUpdateStatus(`[InfiniteScroll] Scrolled ${scrolls} times...`);
                            }
                        }
                    }
                    let tabCount = 1;
                    let tabsEnabled = siteConfig.inPageTabs?.enabled && siteConfig.inPageTabs?.tabSelector;

                    if (tabsEnabled) {
                        tabCount = await page.evaluate((sel) => document.querySelectorAll(sel).length, siteConfig.inPageTabs.tabSelector);
                        if (tabCount === 0) {
                            logAndUpdateStatus(`[InPageTabs] Selector "${siteConfig.inPageTabs.tabSelector}" not found. Falling back to default single scrape.`, null, 'warn');
                            tabCount = 1;
                            tabsEnabled = false;
                        } else {
                            logAndUpdateStatus(`[InPageTabs] Found ${tabCount} categories/tabs to process on this page.`);
                        }
                    }

                    for (let tabIndex = 0; tabIndex < tabCount; tabIndex++) {
                        if (page.isClosed()) break;

                        let currentTabName = `Default`;

                        if (tabsEnabled) {
                            const tabResult = await page.evaluate((sel, idx) => {
                                const tabs = document.querySelectorAll(sel);
                                if (tabs[idx]) {
                                    tabs[idx].scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                                    tabs[idx].click();
                                    return { clicked: true, name: tabs[idx].textContent.trim() };
                                }
                                return { clicked: false, name: null };
                            }, siteConfig.inPageTabs.tabSelector, tabIndex);

                            if (tabResult.clicked) {
                                currentTabName = tabResult.name || `Tab_${tabIndex}`;
                                logAndUpdateStatus(`[InPageTabs] 🔄 Switched to category: ${currentTabName} (${tabIndex + 1}/${tabCount})`);
                                await delay(siteConfig.inPageTabs.delayAfterClickMs || 3500);
                            }
                        }

                        if (siteConfig.humanLikeBehavior?.enabled) {
                            if (siteConfig.humanLikeBehavior.randomScrolling?.enabled) {
                                for (let i = 0; i < getRandomInt(siteConfig.humanLikeBehavior.randomScrolling.scrollCountMin, siteConfig.humanLikeBehavior.randomScrolling.scrollCountMax); i++) {
                                    if (page.isClosed()) break; await randomScroll(page); await delay(getRandomInt(siteConfig.humanLikeBehavior.randomScrolling.scrollDelayMinMs, siteConfig.humanLikeBehavior.randomScrolling.scrollDelayMaxMs));
                                }
                            }
                            if (!page.isClosed() && siteConfig.humanLikeBehavior.randomMouseMovement?.enabled) {
                                for (let i = 0; i < getRandomInt(siteConfig.humanLikeBehavior.randomMouseMovement.movementsPerPageMin, siteConfig.humanLikeBehavior.randomMouseMovement.movementsPerPageMax); i++) {
                                    if (page.isClosed()) break; await randomMouseMove(page); await delay(getRandomInt(200, 500));
                                }
                            }
                        }

                        if (siteConfig.infiniteScroll?.enabled) {
                            logAndUpdateStatus(`[InfiniteScroll] Starting step-scroll for category: ${currentTabName}...`);
                            const scrollStep = siteConfig.infiniteScroll.scrollStep || 700;
                            const scrollPause = siteConfig.infiniteScroll.scrollPauseMs || 1500;
                            const maxScrolls = siteConfig.infiniteScroll.maxScrolls || 100;
                            const unchangedLimit = siteConfig.infiniteScroll.unchangedLimit || 4;

                            let scrolls = 0;
                            let unchangedCount = 0;
                            let previousHeight = await page.evaluate(() => document.body.scrollHeight);

                            while (scrolls < maxScrolls) {
                                if (page.isClosed()) break;
                                await page.evaluate((dist) => window.scrollBy(0, dist), scrollStep);
                                await delay(scrollPause);
                                if (page.isClosed()) break;

                                let newHeight = await page.evaluate(() => document.body.scrollHeight);
                                if (newHeight === previousHeight) {
                                    unchangedCount++;
                                    if (unchangedCount >= unchangedLimit) {
                                        logAndUpdateStatus(`[InfiniteScroll] Reached bottom of ${currentTabName}. Scrolls: ${scrolls}`);
                                        break;
                                    }
                                } else {
                                    unchangedCount = 0;
                                    previousHeight = newHeight;
                                }
                                scrolls++;
                            }
                        }

                        const html = await page.content();

                        if (siteConfig.debugSettings?.enableHtmlCache && siteConfig.debugSettings.htmlCachePath) {
                            const pageIdForFiles = (new URL(page.url() || urlToScrapePage).pathname.split('/').pop()?.replace(/[^a-zA-Z0-9.-]/g, '_') || `threadpage_${currentPageNum}`) + `_tab${tabIndex}`;
                            const htmlCachePath = generateFilePaths(siteConfig.debugSettings.htmlCachePath, siteConfig.siteIdentifier, pageIdForFiles, 'html');
                            await ensureDirectory(path.dirname(htmlCachePath));
                            await fs.writeFile(htmlCachePath, html);
                            logAndUpdateStatus(`HTML cached: ${htmlCachePath}`);
                        }

                        const $ = cheerio.load(html);

                        if (tabIndex === 0) {
                            if (!threadPaginationDetermined && threadPaginConf?.lastPageNumberSelector) {
                                const lastPageElement = $(threadPaginConf.lastPageNumberSelector).last();
                                let lastPageTextOrHref = '';
                                if (lastPageElement.length) lastPageTextOrHref = lastPageElement.attr('href') || lastPageElement.text();

                                if (typeof threadPaginConf.customLastPageExtractor === 'function') {
                                    totalPagesInThread = threadPaginConf.customLastPageExtractor.call(siteConfig, lastPageTextOrHref, siteConfig.baseUrl) || currentPageNum;
                                } else {
                                    totalPagesInThread = parseInt(lastPageTextOrHref.trim(), 10) || currentPageNum;
                                }
                                if (totalPagesInThread < currentPageNum) totalPagesInThread = currentPageNum;
                                threadPaginationDetermined = true;
                            } else if (!threadPaginationDetermined) {
                                totalPagesInThread = currentPageNum;
                                threadPaginationDetermined = true;
                            }
                        }

                        const extractedPageItems = siteConfig.extractPageData.call(siteConfig, $, page.url(), currentTabName);
                        logAndUpdateStatus(`Extracted ${extractedPageItems.length} items from Tab: ${currentTabName}`);

                        const itemsWithContext = extractedPageItems.map(item => ({
                            ...item,
                            _scrapedFromActualUrl: page.url(),
                            _sourceInitialThreadUrl: currentSingleThreadUrl,
                            _siteId: siteId,
                            _taskId: taskId,
                            _categoryIdForDb: categoryIdForDb
                        }));

                        itemsScrapedFromCurrentThread.push(...itemsWithContext);
                        totalItemsExtractedOverall += extractedPageItems.length;
                        itemsExtractedThisThread += extractedPageItems.length;

                        if (tabsEnabled && tabIndex < tabCount - 1) {
                            await page.evaluate(() => window.scrollTo(0, 0));
                            await delay(1000);
                        }
                    }
                    const html = await page.content();
                    if (siteConfig.debugSettings?.enableHtmlCache && siteConfig.debugSettings.htmlCachePath) {
                        const pageIdForFiles = new URL(page.url() || urlToScrapePage).pathname.split('/').pop()?.replace(/[^a-zA-Z0-9.-]/g, '_') || `threadpage_${currentPageNum}`;
                        const htmlCachePath = generateFilePaths(siteConfig.debugSettings.htmlCachePath, siteConfig.siteIdentifier, pageIdForFiles, 'html');
                        await ensureDirectory(path.dirname(htmlCachePath));
                        await fs.writeFile(htmlCachePath, html);
                        logAndUpdateStatus(`HTML cached: ${htmlCachePath}`);
                    }
                    const $ = cheerio.load(html);

                    if (!threadPaginationDetermined && threadPaginConf?.lastPageNumberSelector) {
                        logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Attempting to determine total pages in thread. threadPaginationDetermined is false.`);
                        const lastPageElement = $(threadPaginConf.lastPageNumberSelector).last();
                        let lastPageTextOrHref = '';
                        if (lastPageElement.length) {
                            lastPageTextOrHref = lastPageElement.attr('href') || lastPageElement.text();
                            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Found lastPageElement. Selector: "${threadPaginConf.lastPageNumberSelector}", Text/Href: "${lastPageTextOrHref}"`);
                        }
                        if (typeof threadPaginConf.customLastPageExtractor === 'function') {
                            totalPagesInThread = threadPaginConf.customLastPageExtractor.call(siteConfig, lastPageTextOrHref, siteConfig.baseUrl) || currentPageNum;
                            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] Found lastPage ${totalPagesInThread}`);

                        } else {
                            totalPagesInThread = parseInt(lastPageTextOrHref.trim(), 10) || currentPageNum;
                            logAndUpdateStatus(`[DEBUG_THREAD_PAGINATION] lastPageNumberSelector "${threadPaginConf.lastPageNumberSelector}" NOT FOUND on page ${page.url()}.`, null, 'warn');
                        }
                        if (totalPagesInThread < currentPageNum) totalPagesInThread = currentPageNum;
                        logAndUpdateStatus(`Total pages in thread ${baseThreadUrlForPaging} determined: ${totalPagesInThread}`);
                        threadPaginationDetermined = true;
                    } else if (!threadPaginationDetermined) {
                        totalPagesInThread = currentPageNum;
                        threadPaginationDetermined = true;
                        logAndUpdateStatus(`Could not determine total pages for thread ${baseThreadUrlForPaging}. Assuming current page ${currentPageNum} is the only/last one.`, null, 'warn');
                    }

                    const extractedPageItems = siteConfig.extractPageData.call(siteConfig, $, page.url());
                    logAndUpdateStatus(`Extracted ${extractedPageItems.length} items from ${page.url()}`);

                    const itemsWithContext = extractedPageItems.map(item => ({
                        ...item,
                        _scrapedFromActualUrl: page.url(),
                        _sourceInitialThreadUrl: currentSingleThreadUrl,
                        _siteId: siteId,
                        _taskId: taskId,
                        _categoryIdForDb: categoryIdForDb
                    }));
                    itemsScrapedFromCurrentThread.push(...itemsWithContext);
                    totalItemsExtractedOverall += extractedPageItems.length;
                    itemsExtractedThisThread += extractedPageItems.length;

                } catch (pageError) {
                    logAndUpdateStatus(`Error processing page ${urlToScrapePage} of thread ${currentSingleThreadUrl}: ${pageError.message}`, null, 'error');
                    if (page && !page.isClosed() && siteConfig.debugSettings?.enableScreenshots && siteConfig.debugSettings?.screenshotOnError && siteConfig.debugSettings?.screenshotsPath) {
                        const errorPageId = new URL(page.url() || urlToScrapePage).pathname.split('/').pop()?.replace(/[^a-zA-Z0-9.-]/g, '_') || `error_threadpage${currentPageNum}`;
                        const screenshotPath = generateFilePaths(siteConfig.debugSettings.screenshotsPath, siteConfig.siteIdentifier, errorPageId, 'screenshot');
                        await ensureDirectory(path.dirname(screenshotPath));
                        try { await page.screenshot({ path: screenshotPath, fullPage: siteConfig.debugSettings.screenshotFullPage }); logAndUpdateStatus(`Error screenshot saved: ${screenshotPath}`); }
                        catch (ssError) { logAndUpdateStatus(`Failed to save error screenshot: ${ssError.message}`, null, 'error'); }
                    }
                    break;
                } finally {
                    if (page && !page.isClosed()) await page.close();
                }

                if (currentPageNum >= totalPagesInThread || currentPageNum >= maxPagesToScrapeThread) break;
                currentPageNum++;
                const delayDuration = siteConfig.threadPageSettings?.minPageDelayMs && siteConfig.threadPageSettings?.maxPageDelayMs
                    ? getRandomInt(siteConfig.threadPageSettings.minPageDelayMs, siteConfig.threadPageSettings.maxPageDelayMs)
                    : 3000;
                logAndUpdateStatus(`Pausing for ${delayDuration / 1000}s before next thread page.`);

                await delay(delayDuration);
            }
            logAndUpdateStatus(`Finished scraping thread ${currentSingleThreadUrl}. Extracted ${itemsExtractedThisThread} items.`);

            if (itemsScrapedFromCurrentThread.length > 0) {
                logAndUpdateStatus(`Thread ${threadCounter}/${totalThreadsToProcess} - Starting to save ${itemsScrapedFromCurrentThread.length} items to showcase_products.`);
                let itemsSavedThisThread = 0;

                for (const item of itemsScrapedFromCurrentThread) {
                    try {
                        const insertQuery = `
                            INSERT INTO showcase_products (
                                site_id,
                                source_item_id,
                                source_url,
                                title_original,
                                price_cny,
                                main_image_url,
                                shop_name,
                                category_name, 
                                last_scraped_at
                            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                            ON CONFLICT (site_id, source_item_id)
                            DO UPDATE SET
                                source_url      = EXCLUDED.source_url,
                                title_original  = EXCLUDED.title_original,
                                price_cny       = EXCLUDED.price_cny,
                                main_image_url  = EXCLUDED.main_image_url,
                                shop_name       = EXCLUDED.shop_name,
                                category_name   = EXCLUDED.category_name, 
                                last_scraped_at = NOW(),
                                updated_at      = NOW();
                        `;

                        await pool.query(insertQuery, [
                            siteId,                           
                            item.db_source_item_id,           
                            item.db_source_url,               
                            item.db_title_original,           
                            item.db_price_cny ?? null,        
                            item.db_main_image_url ?? null,   
                            item.db_shop_name ?? null,        
                            item.db_category_name ?? null     
                        ]);
                        totalItemsSavedOverall++;
                        itemsSavedThisThread++;
                    } catch (dbSaveError) {
                        logAndUpdateStatus(`Error saving product to DB (source_item_id: ${item.db_source_item_id}): ${dbSaveError.message}`, null, 'error');
                        console.error(dbSaveError.stack);
                    }
                }
                logAndUpdateStatus(`Finished saving items for thread ${currentSingleThreadUrl}. Successfully saved: ${itemsSavedThisThread} / ${itemsExtractedThisThread}`);
            } else {
                logAndUpdateStatus(`No items extracted from thread ${currentSingleThreadUrl} to save.`);
            }
            const delayBetweenThreads = siteConfig.delayBetweenThreadsMs ?? getRandomInt(5000, 15000);
            logAndUpdateStatus(`Pausing for ${delayBetweenThreads / 1000}s before processing next thread.`);
            await delay(delayBetweenThreads);
        }

        logAndUpdateStatus(`All threads processed. Overall extracted: ${totalItemsExtractedOverall}, Overall saved: ${totalItemsSavedOverall}`);
        return {
            siteId: siteId,
            siteName: siteInfo.name,
            status: totalItemsExtractedOverall > 0 ? (totalItemsSavedOverall === totalItemsExtractedOverall ? 'completed' : 'partial') : 'completed_no_data',
            itemsExtracted: totalItemsExtractedOverall,
            itemsSaved: totalItemsSavedOverall,
        };

    } catch (error) {
        logAndUpdateStatus(`Critical error in runSingleSiteScraper: ${error.message}`, 'failed', 'error');
        console.error(`[SCRAPER_CRITICAL_STACK] ${error.stack}`);
        return {
            siteId: siteId,
            siteName: siteInfo?.name || 'Unknown Site',
            status: 'failed',
            itemsExtracted: totalItemsExtractedOverall,
            itemsSaved: totalItemsSavedOverall,
            error: error.message
        };
    } finally {
        if (browser && browser.connected) {
            await browser.close();
            logAndUpdateStatus('(ThreadScraper) Browser instance closed.');
        }
    }
}