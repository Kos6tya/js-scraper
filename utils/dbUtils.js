import pool from "../db.js";

export const getCategoryIdFromUrl = async (categoryUrl) => {
    if (!categoryUrl) {
        throw { status: 400, message: 'Category URL is required.' };
    }
    const categoryQuery = `SELECT id FROM categories WHERE url = $1 LIMIT 1`;
    const categoryResult = await pool.query(categoryQuery, [categoryUrl]); 
    if (categoryResult.rows.length === 0) {
        throw { status: 404, message: `Category with URL ${categoryUrl} not found.` };
    }
    return categoryResult.rows[0].id;
};

export const generateFileName = (categoryUrlFromClient, type, format, telegramOnly) => {
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let fileNameBase = type; 

    try {
        if (categoryUrlFromClient) {
            const urlParts = categoryUrlFromClient.match(/^(?:https?:\/\/)?(?:[^@\n]+@)?(?:www\.)?([^:\/\n?]+)/im);
            if (urlParts && urlParts[1]) {
                fileNameBase = urlParts[1].replace(/\./g, '_') + `_${type}`;
            } else {
                const pathPart = new URL(categoryUrlFromClient).pathname.split('/').filter(Boolean).pop() || 'category';
                fileNameBase = pathPart.replace(/[^a-zA-Z0-9_.-]/g, '_') + `_${type}`;
            }
        }
    } catch (e) {
        console.warn("Could not parse category URL for filename, using default base.", e);
    }
    return `${fileNameBase}_${telegramOnly ? 'tg_only_' : ''}${timestamp}.${format}`;
};

export const escapeCsvCell = (cell) => {
    const cellString = String(cell === null || cell === undefined ? "" : cell);
    if (cellString.includes('"') || cellString.includes(',') || cellString.includes('\n') || cellString.includes(';')) {
        return `"${cellString.replace(/"/g, '""')}"`;
    }
    return cellString;
};