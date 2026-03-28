import db from '../db.js';

export const getProductsBySiteId = async (req, res) => {
    const siteId = parseInt(req.query.site_id, 10);
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const offset = (page - 1) * limit;

    try {
        if (!siteId) {
            return res.status(400).json({ message: 'site_id is required' });
        }

        const productsSql = `
            SELECT
                id,
                site_id,
                source_item_id,
                source_url,
                title_original,
                price_cny,
                main_image_url,
                shop_name,
                last_scraped_at,
                updated_at
            FROM showcase_products
            WHERE site_id = $1
            ORDER BY last_scraped_at DESC
            LIMIT $2 OFFSET $3;
        `;

        const countSql = `
            SELECT COUNT(id) AS total_count
            FROM showcase_products
            WHERE site_id = $1;
        `;

        const productsResult = await db.query(productsSql, [siteId, limit, offset]);
        const totalCountResult = await db.query(countSql, [siteId]);

        const totalProducts = parseInt(totalCountResult.rows[0].total_count, 10);
        const totalPages = Math.ceil(totalProducts / limit);

        res.json({
            products: productsResult.rows,
            totalProducts,
            currentPage: page,
            totalPages,
        });

    } catch (error) {
        console.error(`[API /products/by-site] Error:`, error);
        res.status(500).json({ message: 'Internal server error while fetching products.' });
    }
};

export const getProductById = async (req, res) => {
    const { id } = req.params;

    try {
        if (!id) {
            return res.status(400).json({ message: 'Product id is required' });
        }

        const result = await db.query(
            `SELECT * FROM showcase_products WHERE id = $1 LIMIT 1`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: `Product with id ${id} not found.` });
        }

        res.json({ product: result.rows[0] });

    } catch (error) {
        console.error(`[API /products/:id] Error:`, error);
        res.status(500).json({ message: 'Internal server error while fetching the product.' });
    }
};

export const getAllProducts = async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    try {
        const productsResult = await db.query(
            `SELECT * FROM showcase_products ORDER BY last_scraped_at DESC LIMIT $1 OFFSET $2`,
            [limit, offset]
        );

        const totalCountResult = await db.query(`SELECT COUNT(id) AS total_count FROM showcase_products`);
        const totalProducts = parseInt(totalCountResult.rows[0].total_count, 10);
        const totalPages = Math.ceil(totalProducts / limit);

        res.json({
            products: productsResult.rows,
            totalProducts,
            currentPage: page,
            totalPages,
        });

    } catch (error) {
        console.error(`[API /products/all] Error:`, error);
        res.status(500).json({ message: 'Internal server error while fetching products.' });
    }
};