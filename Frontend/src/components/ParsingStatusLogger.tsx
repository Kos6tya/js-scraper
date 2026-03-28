import React, { useEffect, useState, useRef, useCallback } from 'react';
import axios from 'axios';
import { TaskStatusResponse } from '../types';

interface ParsingStatusLoggerProps {
  taskId: string | null | undefined;
  usedForumUrl: string | null | undefined;
  fetchResultsByForumUrl: (url: string, page: number, forceFresh: boolean) => void;
  onPollingStopped?: (finalStatus: string) => void;
  initialParsingStatus?: string[];
  setParsingStatusParent: React.Dispatch<React.SetStateAction<string[]>>;
  parsingStatusParent: string[];
}

const ParsingStatusLogger: React.FC<ParsingStatusLoggerProps> = ({
  taskId,
  usedForumUrl,
  fetchResultsByForumUrl,
  onPollingStopped,
  initialParsingStatus = [],
  setParsingStatusParent,
  parsingStatusParent
}) => {
  const intervalIdRef = useRef<NodeJS.Timeout | number | null>(null);
  const isFinalProcessingDoneRef = useRef<boolean>(false);

  const stableFetchResults = useCallback(fetchResultsByForumUrl, [fetchResultsByForumUrl]);

  useEffect(() => {
    if (!taskId) {
      if (intervalIdRef.current) {
        clearInterval(intervalIdRef.current as NodeJS.Timeout | number);
        intervalIdRef.current = null;
      }
      isFinalProcessingDoneRef.current = true;
      return;
    }

    isFinalProcessingDoneRef.current = false;
    if (intervalIdRef.current) {
      clearInterval(intervalIdRef.current as NodeJS.Timeout | number);
      intervalIdRef.current = null;
    }
    if (initialParsingStatus.length > 0 && parsingStatusParent.length === 0) {
      setParsingStatusParent(initialParsingStatus);
    }

    const checkStatus = async () => {
      if (isFinalProcessingDoneRef.current || !taskId) {
        if (intervalIdRef.current) {
          clearInterval(intervalIdRef.current as NodeJS.Timeout | number);
          intervalIdRef.current = null;
        }
        return;
      }

      try {
        const res = await axios.get<TaskStatusResponse>(
          `http://localhost:5000/api/scrape/task/${taskId}/status`
        );

        if (isFinalProcessingDoneRef.current || !taskId) return;

        const { message, status, resultSummary, errorMessage } = res.data;
        const isTaskReallyFinished =
          status === "completed" || status === "failed" || status === "error" ||
          status === "partial" || status === "completed_no_data";

        if (!isTaskReallyFinished && message) {
          setParsingStatusParent((prev) => {
            const timestampedMsg = `[${new Date().toLocaleTimeString()}] ${message}`;
            if (prev.length > 0 && prev[prev.length - 1].substring(prev[prev.length - 1].indexOf(']') + 2) === message) {
              return prev;
            }
            return [...prev, timestampedMsg];
          });
        }

        if (isTaskReallyFinished && !isFinalProcessingDoneRef.current) {
          isFinalProcessingDoneRef.current = true;
          if (intervalIdRef.current) {
            clearInterval(intervalIdRef.current as NodeJS.Timeout | number);
            intervalIdRef.current = null;
          }

          let finalMessageTextPart = "";
          if (status === "completed") {
            finalMessageTextPart = message || "Task completed successfully.";
            if (resultSummary) finalMessageTextPart += ` (Extracted: ${resultSummary.itemsExtracted ?? 'N/A'}, Saved: ${resultSummary.itemsSaved ?? 'N/A'})`;
          } else if (status === "failed") {
            finalMessageTextPart = `Task execution error: ${message || errorMessage || 'Unknown error.'}`;
          } else {
            finalMessageTextPart = `Task finished with status "${status}"${message ? (': ' + message) : '.'}`;
          }
          const finalDisplayMessage = `[${new Date().toLocaleTimeString()}] ${finalMessageTextPart} Loading comments...`;

          setParsingStatusParent(prev => {
            if (prev.length > 0 && prev[prev.length - 1].includes(finalMessageTextPart) && prev[prev.length - 1].includes("Loading comments...")) return prev;
            return [...prev, finalDisplayMessage];
          });

          if (onPollingStopped) onPollingStopped(status);
          if (usedForumUrl) stableFetchResults(usedForumUrl, 1, true);
        }
      } catch (err: any) {
        if (isFinalProcessingDoneRef.current || !taskId) return;
        console.error("[ParsingStatusLogger] Error:", err);
        let errorLogMessage = `[${new Date().toLocaleTimeString()}] `;
        if (axios.isAxiosError(err) && err.response) {
          const serverErrorMsg = err.response.data?.error || err.response.data?.message || `Status ${err.response.status}`;
          errorLogMessage += `Server error (${err.response.status}): ${serverErrorMsg}`;
          if (err.response.status === 404) {
            errorLogMessage = `[${new Date().toLocaleTimeString()}] Task (${taskId}) not found.`;
            if (intervalIdRef.current) { clearInterval(intervalIdRef.current as NodeJS.Timeout | number); intervalIdRef.current = null; }
            isFinalProcessingDoneRef.current = true;
            if (onPollingStopped) onPollingStopped("task_not_found");
          }
        } else if (axios.isAxiosError(err) && err.request) {
          errorLogMessage += "Network error.";
        } else {
          errorLogMessage += `Critical error: ${err.message || 'Unknown error'}`;
          if (intervalIdRef.current) { clearInterval(intervalIdRef.current as NodeJS.Timeout | number); intervalIdRef.current = null; }
          isFinalProcessingDoneRef.current = true;
          if (onPollingStopped) onPollingStopped("client_error");
        }
        setParsingStatusParent((prev) => [...prev, errorLogMessage]);
      }
    };

    checkStatus();
    intervalIdRef.current = setInterval(checkStatus, 3000);

    return () => {
      if (intervalIdRef.current) {
        clearInterval(intervalIdRef.current as NodeJS.Timeout | number);
        intervalIdRef.current = null;
      }
    };
  }, [taskId, usedForumUrl, stableFetchResults, onPollingStopped, initialParsingStatus, setParsingStatusParent, parsingStatusParent]);

  return (
    <section className="mb-4">
      <h4>Console</h4>
      <pre className="bg-dark text-light p-3 rounded" style={{ maxHeight: "300px", overflowY: "auto", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
        {parsingStatusParent.length === 0 && <p>Waiting for task to start...</p>}
        {parsingStatusParent.map((statusMsg, index) => (
          <div key={index}>{statusMsg}</div>
        ))}
      </pre>
    </section>
  );
};

export default ParsingStatusLogger;