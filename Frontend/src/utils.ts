import axios from "axios";
import { ForumInfo } from "./types";

export function extractDomain(url: string): string {
  try {
    let fullUrl = url;
    if (!/^https?:\/\//i.test(url)) {
      fullUrl = "http://" + url;
    }
    const { hostname } = new URL(fullUrl);
    return hostname.replace(/^www\./, "");
  } catch {
    const noProtocol = url.replace(/^https?:\/\//, "");
    return noProtocol.replace(/^www\./, "").split("/")[0];
  }
}

export const getSiteIdByUrl = async (url: string): Promise<number | null> => {
  try {
    const response = await axios.post("http://localhost:5000/api/sites/id", {
      url,
    });
    return response.data?.siteId || null;
  } catch (error) {
    console.error("Error siteId:", error);
    return null;
  }
};

export const forumsDropdownData: ForumInfo[] = [

];