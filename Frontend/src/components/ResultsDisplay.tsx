import React, { useRef, useEffect } from 'react';
import { ScrapedResult } from '../types';

const TABLE_AREA_FIXED_HEIGHT_PX = 650;
const MESSAGE_AREA_MIN_HEIGHT_PX = 150;

interface ResultsDisplayProps {
  results: ScrapedResult[];
  loadingResults: boolean;
  currentPage: number;
  totalPages: number;
  fetchResultsBySiteId: (page: number, isNewSearch: boolean) => void;
  usedSiteId: number | null;
  pageSize: number;
}

const ResultsDisplay: React.FC<ResultsDisplayProps> = ({
  results,
  loadingResults,
  currentPage,
  totalPages,
  fetchResultsBySiteId,
  usedSiteId,
  pageSize,
}) => {
  const resultsHeaderRef = useRef<HTMLHeadingElement>(null);
  const tableContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loadingResults && resultsHeaderRef.current && results.length > 0) {
      const headerRect = resultsHeaderRef.current.getBoundingClientRect();
      if (headerRect.top < 0 || headerRect.top > window.innerHeight * 0.1) {
        resultsHeaderRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [currentPage, results.length, loadingResults]);

  useEffect(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0;
    }
  }, [currentPage, results.length]);

  const commonButtonStyles: React.CSSProperties = { backgroundColor: "#0d6efd", transition: "background-color 0.3s ease" };
  const commonButtonHoverStyles: React.CSSProperties = { backgroundColor: "#0b5ed7" };

  const showTable = usedSiteId && (loadingResults || results.length > 0);

  return (
    <section id="resultsTable" className="mt-4">
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h4 className="mb-0" ref={resultsHeaderRef}>Scraped Results</h4>
      </div>

      <div
        ref={tableContainerRef}
        className="table-container-wrapper shadow-sm"
        style={{
          border: "1px solid #dee2e6",
          borderRadius: "0.25rem",
          height: showTable ? `${TABLE_AREA_FIXED_HEIGHT_PX}px` : `${MESSAGE_AREA_MIN_HEIGHT_PX}px`,
          overflow: "auto",
          position: "relative",
          transition: "height 0.2s ease-out",
        }}
      >
        {loadingResults && (
          <div className="d-flex justify-content-center align-items-center h-100">
            <div className="text-center">
              <div className="spinner-border text-primary" role="status">
                <span className="visually-hidden">Loading...</span>
              </div>
              <p className="mt-2 text-muted">Loading data...</p>
            </div>
          </div>
        )}

        {!loadingResults && results.length > 0 && (
          <table className="table table-bordered table-hover table-striped align-middle bg-white mb-0" style={{ minWidth: "1100px", fontSize: "0.9rem" }}>
            <thead className="table-light sticky-top" style={{ top: "-1px", zIndex: 1 }}>
              <tr>
                <th style={{ width: "5%" }}>ID</th>
                <th style={{ width: "5%" }}>Site ID</th>
                <th style={{ width: "10%" }}>Source Item ID</th>
                <th style={{ width: "20%" }}>Source URL</th>
                <th style={{ width: "20%" }}>Title</th>
                <th style={{ width: "8%" }}>Price (CNY)</th>
                <th style={{ width: "15%" }}>Image</th>
                <th style={{ width: "10%" }}>Shop</th>
                <th style={{ width: "7%" }}>Last Scraped</th>
              </tr>
            </thead>
            <tbody>
              {results.map((item) => (
                <tr key={item.id}>
                  <td>{item.id}</td>
                  <td>{item.site_id}</td>
                  <td style={{ wordBreak: "break-all" }}>{item.source_item_id || "—"}</td>
                  <td style={{ wordBreak: "break-all" }}>
                    {item.source_url ? (
                      <a href={item.source_url} target="_blank" rel="noopener noreferrer" title={item.source_url}>
                        {item.source_url.length > 30 ? item.source_url.substring(0, 27) + "..." : item.source_url}
                      </a>
                    ) : "—"}
                  </td>
                  <td style={{ wordBreak: "break-word" }}>{item.title_original || "—"}</td>
                  <td>{item.price_cny ?? "—"}</td>
                  <td>
                    {item.main_image_url ? (
                      <a href={item.main_image_url} target="_blank" rel="noopener noreferrer" title={item.main_image_url}>
                        <img src={item.main_image_url} alt="product" style={{ maxHeight: "48px", maxWidth: "80px", objectFit: "contain" }} />
                      </a>
                    ) : "—"}
                  </td>
                  <td style={{ wordBreak: "break-word" }}>{item.shop_name || "—"}</td>
                  <td>{item.last_scraped_at ? new Date(item.last_scraped_at).toLocaleString() : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!loadingResults && results.length === 0 && usedSiteId && (
          <div className="d-flex justify-content-center align-items-center h-100">
            <p className="text-muted mb-0">No results found for this query.</p>
          </div>
        )}

        {!usedSiteId && !loadingResults && (
          <div className="d-flex justify-content-center align-items-center h-100">
            <p className="text-muted mb-0">Run a search to see results.</p>
          </div>
        )}
      </div>

      {(usedSiteId && (!loadingResults || totalPages > 0)) && (
        <div className="d-flex justify-content-center align-items-center my-4 gap-2" style={{ minHeight: '38px' }}>
          {totalPages > 0 ? (
            <>
              <button
                type="button" className="btn btn-sm text-white" style={commonButtonStyles}
                onMouseEnter={(e) => Object.assign(e.currentTarget.style, commonButtonHoverStyles)}
                onMouseLeave={(e) => Object.assign(e.currentTarget.style, commonButtonStyles)}
                onClick={() => fetchResultsBySiteId(currentPage - 1, false)}
                disabled={currentPage <= 1 || loadingResults}
              >
                <i className="bi bi-arrow-left"></i>
              </button>
              <span className="align-self-center text-muted" style={{ fontSize: "0.9em" }}>
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button" className="btn btn-sm text-white" style={commonButtonStyles}
                onMouseEnter={(e) => Object.assign(e.currentTarget.style, commonButtonHoverStyles)}
                onMouseLeave={(e) => Object.assign(e.currentTarget.style, commonButtonStyles)}
                onClick={() => fetchResultsBySiteId(currentPage + 1, false)}
                disabled={currentPage >= totalPages || loadingResults}
              >
                <i className="bi bi-arrow-right"></i>
              </button>
            </>
          ) : (
            loadingResults && <span className="align-self-center text-muted" style={{ fontSize: "0.9em" }}>Loading pages...</span>
          )}
        </div>
      )}
    </section>
  );
};

export default ResultsDisplay;