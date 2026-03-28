import db from '../db.js';
import { runSingleSiteScraper } from "../scraper.js";
import { scrapeCategoryForThreadUrls } from '../categoryScraper.js';
import { v4 as uuidv4 } from 'uuid';
import { createTask, updateTask, getTask } from '../taskManager.js';
import path from 'path';
import { pathToFileURL } from 'node:url';
import { runProductDetailsScraper } from "../productScraper.js";

export const startSiteScraping = async (req, res) => {
    const { maxCategoryPages, maxForumPages, startCategoryPage } = req.body;

    const { id: siteIdParam } = req.params;
    const siteId = parseInt(siteIdParam, 10);

    if (isNaN(siteId)) {
        return res.status(400).json({ error: 'Invalid Site ID format' });
    }

    let siteInfo;
    let siteConfig;
    const taskId = uuidv4();

    const logAndUpdateController = (message, statusOverride = null, level = 'info') => {
        const logMessage = `[Controller][Task:${taskId}] ${message}`;
        if (level === 'error') console.error(logMessage); else console.log(logMessage);
        if (taskId) updateTask(taskId, { message, ...(statusOverride && { status: statusOverride }) });
    };

    try {
        const siteInfoResult = await db.query('SELECT id, name, url, config_file FROM sites WHERE id = $1', [siteId]);
        siteInfo = siteInfoResult.rows[0];

        if (!siteInfo) {
            return res.status(404).json({ error: `Site with ID ${siteId} not found.` });
        }
        if (!siteInfo.config_file) {
            return res.status(400).json({ error: `Config file not specified for site ${siteInfo.name}.` });
        }

        try {
            const absoluteConfigPath = path.resolve(process.cwd(), 'configs', siteInfo.config_file);
            const configFileURL = pathToFileURL(absoluteConfigPath).href;
            const configModule = await import(configFileURL);
            const expectedConfigName = siteInfo.config_file.replace(/\.config\.js$/, '') + 'Config';
            siteConfig = configModule[expectedConfigName];
            if (!siteConfig) throw new Error(`Config object "${expectedConfigName}" not found.`);
        } catch (configError) {
            console.error(`[Controller][Task:${taskId}] Error loading site config: ${configError.message}`);
            return res.status(500).json({ error: `Failed to load site configuration: ${configError.message}` });
        }

        const { forumUrlsToScrape } = req.body;
        if (!forumUrlsToScrape || !Array.isArray(forumUrlsToScrape) || forumUrlsToScrape.length === 0) {
            return res.status(400).json({ error: 'Bad Request: `forumUrlsToScrape` array is required.' });
        }

        const validInitialUrls = forumUrlsToScrape.filter(url => typeof url === 'string' && url.trim() !== '');
        if (validInitialUrls.length === 0) {
            return res.status(400).json({ error: 'Bad Request: No valid URLs provided in `forumUrlsToScrape`.' });
        }

        createTask(taskId, siteInfo.name);
        logAndUpdateController(`Initiating task for site ${siteInfo.name}. Strategy: ${siteConfig.scrapingStrategy || 'singleTopic'}.`, 'running');

        (async () => {
            let finalResult;
            try {
                let urlsForTopicScraper = [];
                let categoryIdForTopics = null;

                if (siteConfig.scrapingStrategy === 'categoryThenThreads') {
                    const initialCategoryUrlRelative = validInitialUrls[0];
                    const initialCategoryUrlFull = new URL(initialCategoryUrlRelative, siteConfig.baseUrl || siteInfo.url).href;
                    logAndUpdateController(`Strategy 'categoryThenThreads'. Processing category: ${initialCategoryUrlFull}`);

                    try {
                        let categoryQuery = await db.query(
                            'SELECT id, name FROM categories WHERE site_id = $1 AND url = $2',
                            [siteId, initialCategoryUrlRelative]
                        );
                        if (categoryQuery.rows.length > 0) {
                            categoryIdForTopics = categoryQuery.rows[0].id;
                            logAndUpdateController(`Found existing category '${categoryQuery.rows[0].name || initialCategoryUrlRelative}' with ID ${categoryIdForTopics}`);
                        } else {
                            let categoryName = null;
                            const newCategory = await db.query(
                                'INSERT INTO categories (site_id, url, name, scraped_at) VALUES ($1, $2, $3, NOW()) RETURNING id',
                                [siteId, initialCategoryUrlRelative, categoryName]
                            );
                            categoryIdForTopics = newCategory.rows[0].id;
                            logAndUpdateController(`Created new category entry for URL ${initialCategoryUrlRelative} with ID ${categoryIdForTopics}`);
                        }
                    } catch (dbCatError) {
                        logAndUpdateController(`DB error processing category ${initialCategoryUrlRelative}: ${dbCatError.message}`, 'failed');
                        updateTask(taskId, { status: 'failed', message: `DB error with category: ${dbCatError.message}` });
                        return;
                    }

                    const collectedThreadUrls = await scrapeCategoryForThreadUrls(siteConfig, initialCategoryUrlFull, taskId, logAndUpdateController, maxCategoryPages, startCategoryPage);

                    if (collectedThreadUrls && collectedThreadUrls.length > 0) {
                        urlsForTopicScraper = collectedThreadUrls;
                        logAndUpdateController(`Collected ${urlsForTopicScraper.length} thread URLs from category.`);
                    } else {
                        logAndUpdateController(`No thread URLs collected from category ${initialCategoryUrlFull}. Nothing to pass to topic scraper.`, 'completed');
                        updateTask(taskId, { status: 'completed', message: `No threads found in category: ${initialCategoryUrlFull}.`, result: { itemsExtracted: 0, itemsSaved: 0 } });
                        return;
                    }
                } else {
                    urlsForTopicScraper = validInitialUrls;
                    logAndUpdateController(`Strategy 'singleTopic'. Processing ${urlsForTopicScraper.length} provided URL(s) as topics.`);
                }

                if (urlsForTopicScraper.length > 0) {
                    logAndUpdateController(`Passing ${urlsForTopicScraper.length} thread URL(s) to topic scraper.`);
                    finalResult = await runSingleSiteScraper(siteId, urlsForTopicScraper, taskId, siteInfo, categoryIdForTopics, maxForumPages, logAndUpdateController);
                    updateTask(taskId, {
                        status: finalResult.status || 'completed',
                        message: `Topic scraping completed. Extracted: ${finalResult.itemsExtracted}, Saved: ${finalResult.itemsSaved}.`,
                        result: finalResult
                    });
                } else if (siteConfig.scrapingStrategy === 'categoryThenThreads') {
                    logAndUpdateController("No thread URLs to process after category scraping.", finalResult?.status || 'completed');
                }

            } catch (error) {
                console.error(`[Controller][Task:${taskId}] Overall scraping process FAILED:`, error.message, error.stack);
                updateTask(taskId, {
                    status: 'failed',
                    message: `Overall scraping process failed: ${error.message}`,
                    error: { message: error.message, stack: error.stack }
                });
            }
        })();

        res.status(202).json({
            message: `Scraping process initiated for site: ${siteInfo.name}. Strategy: ${siteConfig.scrapingStrategy || 'singleTopic'}.`,
            taskId: taskId
        });

    } catch (error) {
        console.error(`[Controller][Task:${taskId || 'setup'}] Error in startSiteScraping (setup phase):`, error.message, error.stack);
        if (taskId && getTask(taskId)) {
            updateTask(taskId, { status: 'failed', message: `Setup failed: ${error.message}` });
        }
        const errorMessage = error.message || `Scraping setup failed for site ID ${siteIdParam}`;
        res.status(500).json({ error: errorMessage });
    }
};

export const getScrapingTaskStatus = async (req, res) => {
    const { taskId } = req.params;
    const task = getTask(taskId);

    if (!task) {
        return res.status(404).json({ error: 'Task not found.' });
    }

    const responsePayload = {
        taskId: task.id,
        siteName: task.siteName,
        status: task.status,
        message: task.message,
        startTime: task.startTime,
        lastUpdateTime: task.lastUpdateTime,
    };

    if (task.status === 'completed') {
        responsePayload.resultSummary = {
            itemsExtracted: task.result?.itemsExtracted,
            itemsSaved: task.result?.itemsSaved,
        };
    } else if (task.status === 'failed') {
        responsePayload.errorMessage = task.error?.message;
    }

    res.status(200).json(responsePayload);
};


export const receiveScrapedData = async (req, res) => {
    const scrapedData = req.body;

    if (!scrapedData || !scrapedData.scraper_id || !scrapedData.source_site || !scrapedData.data) {
        return res.status(400).json({ error: 'Bad Request: Missing required fields' });
    }

    console.log(`--- CONTROLLER: RECEIVED DATA VIA /data/submit API ---`);
    console.log(`Scraper ID: ${scrapedData.scraper_id}`);
    console.log(`Source Site: ${scrapedData.source_site}`);

    res.status(201).json({ message: 'Data received by API (placeholder - actual saving logic to be implemented)', scraper_id: scrapedData.scraper_id });
};


export const startPdpScraping = async (req, res) => {
    const taskId = uuidv4();
    createTask(taskId, '1688 PDP Scraper');

    const logAndUpdateController = (message, statusOverride = null, level = 'info') => {
        const logMessage = `[PDP_Controller][Task:${taskId}] ${message}`;
        if (level === 'error') console.error(logMessage); else console.log(logMessage);
        if (taskId) updateTask(taskId, { message, ...(statusOverride && { status: statusOverride }) });
    };

    logAndUpdateController(`Initiating Product Details (PDP) task.`, 'running');

    (async () => {
        try {
            const finalResult = await runProductDetailsScraper(taskId, logAndUpdateController);
            updateTask(taskId, {
                status: 'completed',
                message: `PDP Scraping completed. Processed: ${finalResult.itemsExtracted}, Saved: ${finalResult.itemsSaved}.`,
                result: finalResult
            });
        } catch (error) {
            console.error(`[PDP_Controller][Task:${taskId}] Error FAILED:`, error.message);
            updateTask(taskId, {
                status: 'failed',
                message: `PDP Scraping failed: ${error.message}`,
                error: { message: error.message }
            });
        }
    })();

    res.status(202).json({
        message: `PDP Scraping process initiated.`,
        taskId: taskId
    });
};