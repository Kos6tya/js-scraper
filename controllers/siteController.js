import db from '../db.js'; 

export const getSiteIdByUrl = async (req, res) => {
  const rawUrl = req.body.url;

  try {
    if (!rawUrl) {
      return res.status(400).json({ message: 'URL is required' });
    }

    const cleanedUrl = normalizeUrl(rawUrl);

    const query = 'SELECT id FROM sites WHERE url = $1';
    const result = await db.query(query, [cleanedUrl]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Site not found' });
    }

    res.json({ siteId: result.rows[0].id });
  } catch (error) {
    console.error('Error finding site by URL:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

function normalizeUrl(inputUrl) {
  try {
    const urlObj = new URL(inputUrl);
    return `${urlObj.protocol}//${urlObj.hostname}/`;
  } catch {
    return inputUrl;
  }
}