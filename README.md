# Full-Stack Web Scraper & Data Extractor

![Node.js](https://img.shields.io/badge/Node.js-Environment-green?style=flat-square&logo=node.js)
![Express.js](https://img.shields.io/badge/Express.js-Backend-lightgrey?style=flat-square&logo=express)
![Puppeteer](https://img.shields.io/badge/Puppeteer-Scraping-00D8A2?style=flat-square&logo=puppeteer)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-blue?style=flat-square&logo=postgresql)

A powerful, full-stack web scraping application built with Node.js. This project utilizes headless browser automation, HTML parsing, and advanced stealth techniques to bypass bot detection, along with a dedicated frontend interface for managing scraping tasks.

## Key Features

* **Advanced Web Scraping:** Uses `Puppeteer` for dynamic, JavaScript-rendered content and `Cheerio` for lightning-fast static HTML parsing.
* **Bot Evasion:** Integrates `puppeteer-extra-plugin-stealth` and random user-agent rotation to avoid detection and blockades.
* **Data Export:** Automatically compiles scraped data into downloadable spreadsheets using `ExcelJS`.
* **File Uploads:** Supports file uploading and processing via `Multer` (e.g., uploading a list of URLs to scrape).
* **Full-Stack Architecture:** Concurrent running of a Node/Express backend API and a custom frontend interface.
* **Database Integration:** Saves and manages scraped data persistently using `PostgreSQL`.

## Tech Stack

* **Backend:** Node.js, Express.js.
* **Scraping Engine:** Puppeteer, Cheerio, Axios, Node-Fetch.
* **Database:** PostgreSQL (`pg`).
* **Utilities:** ExcelJS (data export), Multer (file handling), UUID.
* **Development:** Nodemon, Concurrently.

## Local Setup & Installation

Follow these steps to get the project running on your local machine.

### 1. Prerequisites
Ensure you have the following installed on your system:
* [Node.js](https://nodejs.org/en)
* [PostgreSQL and pgAdmin](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads)

### 2. Clone the repository

```bash
git clone [https://github.com/YourUsername/js-scraper.git](https://github.com/YourUsername/js-scraper.git)
cd js-scraper
```

### 3. Database Setup

Open pgAdmin and register a new server (Name: scrape, Host: localhost).

Create a new Database (Name: scrape).

Open the Query Tool in pgAdmin and run the initialization scripts provided in the Database Schema section below to create all necessary tables and triggers.

### 4. Environment Variables

Rename the .env.example file to .env in the root directory and update it with your PostgreSQL credentials (default user/password is usually postgres):

```env
PORT=3000
DB_HOST=localhost
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=scrape
DB_PORT=5432
```

### 5. Install Dependencies

Install dependencies for both the backend and frontend:

```bash
# Install backend dependencies
npm install

# Install frontend dependencies
cd Frontend
npm install
cd ..
```

### 6. Run the Application

Launch both the backend API and the frontend client concurrently:

```bash
npm run start
```

## Database Schema & Initialization

Expand the section below to copy the SQL scripts required to initialize your database, create relations, and insert default configuration paths.

<details>
<summary><strong>Click here to view the SQL Scripts (ERD, Tables, & Triggers)</strong></summary>

```sql
-- 1. Create Tables
CREATE TABLE IF NOT EXISTS public.sites (
    id serial NOT NULL,
    name text COLLATE pg_catalog."default" NOT NULL,
    url text COLLATE pg_catalog."default" NOT NULL,
    config_file text COLLATE pg_catalog."default" NOT NULL,
    CONSTRAINT sites_pkey PRIMARY KEY (id),
    CONSTRAINT sites_url_key UNIQUE (url)
);

CREATE TABLE IF NOT EXISTS public.categories (
    id serial NOT NULL,
    site_id integer NOT NULL,
    url text COLLATE pg_catalog."default" NOT NULL,
    name text COLLATE pg_catalog."default",
    scraped_at timestamp with time zone,
    CONSTRAINT categories_pkey PRIMARY KEY (id),
    CONSTRAINT categories_url_key UNIQUE (url)
);

CREATE TABLE IF NOT EXISTS public.forums (
    id serial NOT NULL,
    site_id integer NOT NULL,
    url text COLLATE pg_catalog."default",
    category_id integer,
    CONSTRAINT forums_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.comments (
    id serial NOT NULL,
    forum_id integer,
    username text COLLATE pg_catalog."default",
    content text COLLATE pg_catalog."default",
    posted_at timestamp without time zone,
    telegram_usernames text[] COLLATE pg_catalog."default",
    scraped_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    user_link text COLLATE pg_catalog."default",
    CONSTRAINT comments_pkey PRIMARY KEY (id),
    -- Handle duplicate comments
    CONSTRAINT comments_unique_author_time_forum UNIQUE (username, posted_at, forum_id)
);

CREATE TABLE IF NOT EXISTS public.showcase_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    site_id INTEGER NOT NULL,
    source_item_id TEXT NOT NULL,                  
    source_url TEXT NOT NULL,                  
    title_original TEXT,                           
    title_translated TEXT,                           
    price_cny NUMERIC(12, 2),                
    price_min_cny NUMERIC(12, 2),                
    price_max_cny NUMERIC(12, 2),                
    main_image_url TEXT,                           
    image_urls TEXT[],                        
    shop_name TEXT,                           
    shop_id TEXT,                           
    shop_url TEXT,                           
    category_name TEXT,                           
    brand TEXT,                           
    sales_count INTEGER,                        
    rating NUMERIC(3, 2),                  
    reviews_count INTEGER,                        
    min_order_quantity INTEGER DEFAULT 1,              
    is_free_shipping BOOLEAN DEFAULT FALSE,          
    is_active BOOLEAN DEFAULT TRUE,           
    last_scraped_at TIMESTAMP WITH TIME ZONE,       
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT showcase_products_source_unique UNIQUE (site_id, source_item_id)
);

-- 2. Add Foreign Keys
ALTER TABLE IF EXISTS public.categories
    ADD CONSTRAINT categories_site_id_fkey FOREIGN KEY (site_id)
    REFERENCES public.sites (id) ON DELETE CASCADE;

ALTER TABLE IF EXISTS public.comments
    ADD CONSTRAINT comments_forum_id_fkey FOREIGN KEY (forum_id)
    REFERENCES public.forums (id) ON DELETE CASCADE;

ALTER TABLE IF EXISTS public.forums
    ADD CONSTRAINT forums_category_id_fkey FOREIGN KEY (category_id)
    REFERENCES public.categories (id) ON DELETE SET NULL;

ALTER TABLE IF EXISTS public.forums
    ADD CONSTRAINT forums_site_id_fkey FOREIGN KEY (site_id)
    REFERENCES public.sites (id) ON DELETE CASCADE;

ALTER TABLE IF EXISTS public.showcase_products
    ADD CONSTRAINT showcase_products_site_id_fkey FOREIGN KEY (site_id)
    REFERENCES public.sites (id) ON DELETE CASCADE;

-- 3. Create Indexes
CREATE INDEX IF NOT EXISTS idx_showcase_products_site_id ON public.showcase_products (site_id);
CREATE INDEX IF NOT EXISTS idx_showcase_products_source_item_id ON public.showcase_products (source_item_id);
CREATE INDEX IF NOT EXISTS idx_showcase_products_price_cny ON public.showcase_products (price_cny);
CREATE INDEX IF NOT EXISTS idx_showcase_products_is_active ON public.showcase_products (is_active);
CREATE INDEX IF NOT EXISTS idx_showcase_products_created_at ON public.showcase_products (created_at DESC);

-- 4. Create Triggers
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_showcase_products_updated_at
    BEFORE UPDATE ON public.showcase_products
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- 5. Insert Initial Configuration Paths
INSERT INTO public.sites (id, name, url, config_file)
VALUES 
  (1, 'BooksToScrape', '[http://books.toscrape.com/](http://books.toscrape.com/)', 'booksToScrape.config.js'),
  (2, '1688', '[https://www.1688.com/](https://www.1688.com/)', 'alibaba1688.config.js')
ON CONFLICT (url) DO NOTHING;
```

</details>

<details>
<summary><strong>Database Maintenance: Remove Duplicates</strong></summary>

If you need to clean up existing duplicates in the comments table before applying the unique constraints, run this query:

```sql
DELETE FROM public.comments
WHERE id IN (
    SELECT id
    FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY username, posted_at, forum_id ORDER BY id ASC) as rn
        FROM public.comments
    ) t
    WHERE t.rn > 1
);
```

</details>