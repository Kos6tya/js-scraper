import React, { useState, useEffect } from 'react';
import ForumInfoDropdown from './ForumInfoDropdown';
import { forumsDropdownData } from '../utils';
import { extractDomain } from '../utils';

interface ParsingFormProps {
  onSubmit: (url: string, maxCat: number, maxForum: number, startCat: number) => void;
  onPdpSubmit: () => void;
  loading: boolean;
  error: string | null;
}

const ParsingForm: React.FC<ParsingFormProps> = ({ onSubmit, onPdpSubmit, loading, error }) => {
  const [forumUrlTemplate, setForumUrlTemplate] = useState("");
  const [currentSiteInstruction, setCurrentSiteInstruction] = useState<React.ReactNode | null>(null);
  const [maxCategoryPages, setMaxCategoryPages] = useState<number>(5);
  const [maxForumPages, setMaxForumPages] = useState<number>(10);
  const [startCategoryPage, setStartCategoryPage] = useState<number>(1);

  useEffect(() => {
    if (forumUrlTemplate.trim() === "") {
      setCurrentSiteInstruction(null);
      return;
    }
    const domain = extractDomain(forumUrlTemplate);
    const foundForum = forumsDropdownData.find(
      (f) => f.name.toLowerCase() === domain.toLowerCase() || extractDomain(f.url).toLowerCase() === domain.toLowerCase()
    );

    if (foundForum && foundForum.requiresAuthForScript) {
      setCurrentSiteInstruction(
        <div className="alert alert-warning mt-2" role="alert" style={{ fontSize: "0.9em", lineHeight: "1.4" }}>
        </div>
      );
    } else if (foundForum) {
      setCurrentSiteInstruction(
        <div className="alert alert-info mt-2" role="alert" style={{ fontSize: "0.9em", lineHeight: "1.4" }}>
        </div>
      );
    } else {
      setCurrentSiteInstruction(null);
    }
  }, [forumUrlTemplate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(forumUrlTemplate.trim(), maxCategoryPages, maxForumPages, startCategoryPage);
  };
  
  const handlePdpSubmit = (e: React.MouseEvent) => {
    e.preventDefault();
    onPdpSubmit();
  };
  
  const commonInputStyle: React.CSSProperties = { fontSize: "0.9rem" };
  const commonLabelStyle: React.CSSProperties = { fontWeight: '500', marginBottom: '0.3rem' };

  return (
    <section className="mb-5">
      <form onSubmit={handleSubmit}>
        <div className="mb-3">
          <label htmlFor="forumUrl" className="form-label fw-semibold">
            <i className="bi bi-globe me-2"></i>Target URL
          </label>
          <input
            id="forumUrl" type="text" className="form-control form-control-lg"
            placeholder="https://example.com/category or https://example.com/item"
            value={forumUrlTemplate} onChange={(e) => setForumUrlTemplate(e.target.value)} required
          />
          {currentSiteInstruction}
          <div className="d-flex justify-content-between align-items-center mt-2">
            <div className="dropdown">
              <span className="dropdown-toggle fw-semibold" data-bs-toggle="dropdown" aria-expanded="false" role="button"
                style={{ color: "#0d6efd", transition: "color 0.3s ease", cursor: "pointer" }}
                onMouseEnter={(e) => { e.currentTarget.style.color = "#0b5ed7"; }}
                onMouseLeave={(e) => { e.currentTarget.style.color = "#0d6efd"; }}>
                Supported Sites
              </span>
              <ForumInfoDropdown />
            </div>
          </div>
        </div>

        <div className="row g-3 mb-3">
          <div className="col-md-4">
            <label htmlFor="startCategoryPageInput" style={commonLabelStyle} className="form-label">Start Page:</label>
            <input id="startCategoryPageInput" type="number" className="form-control" style={commonInputStyle} min={1} value={startCategoryPage}
              onChange={(e) => setStartCategoryPage(Math.max(1, parseInt(e.target.value, 10) || 1))} />
          </div>
          <div className="col-md-4">
            <label htmlFor="maxCategoryPagesInput" style={commonLabelStyle} className="form-label">Max Category Pages:</label>
            <input id="maxCategoryPagesInput" type="number" className="form-control" style={commonInputStyle} min={1} value={maxCategoryPages}
              onChange={(e) => setMaxCategoryPages(Math.max(1, parseInt(e.target.value, 10) || 1))} />
          </div>
          <div className="col-md-4">
            <label htmlFor="maxForumPagesInput" style={commonLabelStyle} className="form-label">Max Topic Pages:</label>
            <input id="maxForumPagesInput" type="number" className="form-control" style={commonInputStyle} min={1} value={maxForumPages}
              onChange={(e) => setMaxForumPages(Math.max(1, parseInt(e.target.value, 10) || 1))} />
          </div>
        </div>

        {error && <div className="alert alert-danger mt-2" role="alert"><i className="bi bi-exclamation-triangle-fill me-2"></i>{error}</div>}

        <div className="d-grid mt-3 gap-2">
          <button type="submit" className="btn btn-lg text-white"
            style={{ backgroundColor: "#0d6efd", transition: "background-color 0.3s" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.backgroundColor = "#0b5ed7"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.backgroundColor = "#0d6efd"; }}
            disabled={loading}>
            <div className="d-inline-block"><i className="bi bi-play-fill me-2"></i></div>
            {loading ? "Starting..." : "Start Scraping"}
          </button>
          
          <button type="button" className="btn btn-lg btn-outline-primary"
            onClick={handlePdpSubmit}
            disabled={loading}>
            <div className="d-inline-block"><i className="bi bi-box-seam me-2"></i></div>
            {loading ? "Processing..." : "Deep Scrape (Fetch 50 Products from DB)"}
          </button>
        </div>
      </form>
    </section>
  );
};

export default ParsingForm;