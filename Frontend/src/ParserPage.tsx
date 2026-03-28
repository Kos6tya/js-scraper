import React, { useState, useCallback, useEffect } from 'react';
import axios from "axios";
import ParsingForm from './components/ParsingForm';
// import ResultsDisplay from './components/ResultsDisplay';
import ParsingStatusLogger from './components/ParsingStatusLogger';
import { ScrapedResult } from './types';
import { getSiteIdByUrl } from './utils';

const PAGE_SIZE = 10;

const ParserPage: React.FC = () => {
  const [results, setResults] = useState<ScrapedResult[]>([]);
  const [loadingForm, setLoadingForm] = useState(false);
  const [loadingResults, setLoadingResults] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [parsingStatus, setParsingStatus] = useState<string[]>([]);
  const [usedSiteId, setUsedSiteId] = useState<number | null>(null);
  const [usedForumUrl, setUsedForumUrl] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);

  const handleFormSubmit = async (url: string, maxCat: number, maxForum: number, startCat: number) => {
    setFormError(null);
    setResults([]);
    setParsingStatus([]);
    setLoadingForm(true);
    setTaskId(null);
    setUsedForumUrl(url);

    try {
      const siteId = await getSiteIdByUrl(url);
      if (!siteId) {
        setFormError("Unknown site or could not determine ID. Please check the URL.");
        setLoadingForm(false);
        return;
      }

      setUsedSiteId(siteId);

      const response = await axios.post(`http://localhost:5000/api/scrape/site/${siteId}`, {
        forumUrlsToScrape: [url],
        maxCategoryPages: maxCat,
        maxForumPages: maxForum,
        startCategoryPage: startCat,
      });

      if (response.data?.taskId) {
        setTaskId(response.data.taskId);
        setParsingStatus([`[${new Date().toLocaleTimeString()}] ${response.data.message || 'Task started...'}`]);
      } else {
        setParsingStatus(["Parsing started, but no taskId received."]);
        setFormError("Failed to retrieve task ID from the server.");
      }
    } catch (err: any) {
      console.error(err);
      setFormError(err.response?.data?.message || "Error starting the parser.");
      setParsingStatus(prev => [...prev, `[${new Date().toLocaleTimeString()}] Launch error: ${err.response?.data?.message || err.message}`]);
    } finally {
      setLoadingForm(false);
    }
  };

  const handlePdpSubmit = async () => {
    setFormError(null);
    setParsingStatus([]);
    setLoadingForm(true);
    setTaskId(null);

    try {
      const response = await axios.post(`http://localhost:5000/api/scrape/pdp`);

      if (response.data?.taskId) {
        setTaskId(response.data.taskId);
        setParsingStatus([`[${new Date().toLocaleTimeString()}] Deep parsing (PDP) started...`]);
      } else {
        setFormError("Failed to retrieve Task ID from the server.");
      }
    } catch (err: any) {
      console.error(err);
      setFormError(err.response?.data?.message || "Error starting the PDP parser.");
    } finally {
      setLoadingForm(false);
    }
  };

  const fetchResultsBySiteId = useCallback(async (page: number, isNewSearch: boolean) => {
    if (!usedSiteId) return;

    setLoadingResults(true);
    if (isNewSearch) {
      setResults([]);
      setCurrentPage(1);
      setTotalPages(1);
    }

    try {
      const res = await axios.get<{ products: ScrapedResult[]; totalProducts: number }>(
        `http://localhost:5000/api/products/by-site`,
        { params: { site_id: usedSiteId, page, limit: PAGE_SIZE } }
      );
      setResults(res.data.products || []);
      setTotalPages(Math.ceil((res.data.totalProducts || 0) / PAGE_SIZE));
      setCurrentPage(page);
    } catch (err: any) {
      setResults([]);
      setTotalPages(1);
    } finally {
      setLoadingResults(false);
    }
  }, [usedSiteId]);

  useEffect(() => {
    if (usedSiteId) {
      fetchResultsBySiteId(1, true);
    } else {
      setResults([]);
      setCurrentPage(1);
      setTotalPages(1);
      setFormError(null);
    }
  }, [usedSiteId, fetchResultsBySiteId]);

  const handlePollingStopped = useCallback((finalStatus: string) => {
    console.log(`[ParserPage] Polling stopped with status: ${finalStatus}`);
  }, []);

  return (
    <div className="container py-5 d-flex flex-column align-items-center">
      <div className="col-12 col-md-12 col-lg-10">
        
        <ParsingForm
          onSubmit={handleFormSubmit}
          onPdpSubmit={handlePdpSubmit} 
          loading={loadingForm}
          error={formError}
        />

        {taskId && (
          <ParsingStatusLogger
            taskId={taskId}
            usedForumUrl={usedForumUrl}
            fetchResultsByForumUrl={(url, page, isNewSearch) => fetchResultsBySiteId(page, isNewSearch)}
            onPollingStopped={handlePollingStopped}
            initialParsingStatus={parsingStatus}
            setParsingStatusParent={setParsingStatus}
            parsingStatusParent={parsingStatus}
          />
        )}

        {!loadingResults && results.length === 0 && usedSiteId && formError && !taskId && (
          <div className="alert alert-danger mt-3">{formError}</div>
        )}
      </div>
    </div>
  );
};

export default ParserPage;