import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from 'cors';
import bodyParser from 'body-parser'; 

import scraperRoutes from './routes/scraperRoutes.js';
import commentsRoutes from './routes/commentsRoutes.js'

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(bodyParser.json()); 
    

app.use('/api', scraperRoutes);
app.use('/api/comments', commentsRoutes);

app.listen(PORT, () => {
    console.log(`Server started on http://localhost:${PORT}`);
});