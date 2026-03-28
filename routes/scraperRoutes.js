import express from 'express';
import { startSiteScraping, startPdpScraping, receiveScrapedData, getScrapingTaskStatus } from '../controllers/scraperController.js';
import { getSiteIdByUrl } from '../controllers/siteController.js';

const router = express.Router();

router.post('/scrape/site/:id', startSiteScraping);

router.post('/scrape/pdp', startPdpScraping);

router.post('/data/submit', receiveScrapedData);
router.post('/sites/id', getSiteIdByUrl);
router.get('/scrape/task/:taskId/status', getScrapingTaskStatus);

export default router;