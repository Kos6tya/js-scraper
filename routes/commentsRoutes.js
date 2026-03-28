import express from 'express';
import {
    getAllProducts,
    getProductsBySiteId,
    getProductById,
} from '../controllers/productsController.js';

const router = express.Router();

router.get('/all', getAllProducts);
router.get('/by-site', getProductsBySiteId);
router.get('/:id', getProductById);

export default router;