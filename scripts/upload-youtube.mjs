import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const KORA_API_BASE = process.env.KORA_API_BASE || "https://api-drive.baselab.web.id";

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function extractKoraFileId(raw) {
  const match = raw.match(/\/files\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : raw.trim();
}

async function downloadFromKora(rawFileIdOrUrl, destPath) {
  const fileId = extractKoraFileId(rawFileIdOrUrl);
  const koraApiKey = process.env.KORA_API_KEY?.trim();
  const headers = { Accept: "*/*" };
  if (koraApiKey) {
    headers.Authorization = `Bearer ${koraApiKey}`;
  }

  const url = `${KORA_API_BASE}/files/${encodeURIComponent(fileId)}/download`;
  console.log(`[Kora] Downloading file ID "${fileId}" from ${url}...`);

  const res = await fetch(url, {
    method: "GET",
    headers,
    redirect: "follow",
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Kora download failed (${res.status} ${res.statusText}): ${errText}`);
  }
  if (!res.body) {
    throw new Error("Kora download returned an empty response body.");
  }

  await fsPromises.mkdir(path.dirname(destPath), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(destPath));

  const stats = await fsPromises.stat(destPath);
  if (stats.size === 0) {
    throw new Error("Downloaded file from Kora is 0 bytes.");
  }
  console.log(`[Kora] Downloaded ${(stats.size / 1024 / 1024).toFixed(2)} MB -> ${destPath}`);
  return stats.size;
}

function resolveCredentials() {
  const tokenJsonRaw = process.env.YOUTUBE_TOKEN_JSON?.trim();
  if (tokenJsonRaw) {
    let parsed;
    try {
      parsed = JSON.parse(tokenJsonRaw);
    } catch (err) {
      throw new Error(`Invalid JSON in YOUTUBE_TOKEN_JSON: ${err.message}`);
    }
    const clientId = parsed.client_id?.trim();
    const clientSecret = parsed.client_secret?.trim() || "";
    const refreshToken = parsed.refresh_token?.trim();
    const tokenUri = parsed.token_uri?.trim() || "https://oauth2.googleapis.com/token";
    if (!clientId || !refreshToken) {
      throw new Error("YOUTUBE_TOKEN_JSON must contain client_id and refresh_token.");
    }
    return { clientId, clientSecret, refreshToken, tokenUri };
  }

  return {
    clientId: requireEnv("YOUTUBE_CLIENT_ID"),
    clientSecret: requireEnv("YOUTUBE_CLIENT_SECRET"),
    refreshToken: requireEnv("YOUTUBE_REFRESH_TOKEN"),
    tokenUri: "https://oauth2.googleapis.com/token",
  };
}

async function getAccessToken({ clientId, clientSecret, refreshToken, tokenUri }) {
  console.log("[YouTube] Refreshing OAuth 2.0 access token...");
  const body = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }

  const res = await fetch(tokenUri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token refresh failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function uploadToYouTube({
  filePath,
  fileSize,
  accessToken,
  title,
  description,
  tags,
  privacyStatus,
  categoryId,
}) {
  const metadata = {
    snippet: {
      title: title.slice(0, 100),
      description,
      tags,
      categoryId,
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
    },
  };

  console.log(`[YouTube] 1/2 Initiating resumable upload ("${metadata.snippet.title}", privacy=${privacyStatus})...`);
  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": fileSize.toString(),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new Error(`YouTube initiate failed (${initRes.status} ${initRes.statusText}): ${errText}`);
  }

  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube initiate response missing Location header.");
  }

  console.log(`[YouTube] 2/2 Streaming ${(fileSize / 1024 / 1024).toFixed(2)} MB to YouTube...`);
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Length": fileSize.toString(),
      "Content-Type": "video/mp4",
    },
    body: fs.createReadStream(filePath),
    duplex: "half",
  });

  const videoData = await putRes.json().catch(() => ({}));
  if (!putRes.ok || !videoData.id) {
    throw new Error(`YouTube upload failed (${putRes.status} ${putRes.statusText}): ${JSON.stringify(videoData)}`);
  }

  const watchUrl = `https://youtu.be/${videoData.id}`;
  console.log(`[YouTube] Upload complete! Video ID: ${videoData.id}`);
  console.log(`[YouTube] URL: ${watchUrl}`);
  console.log(`[YouTube] Privacy reported by API: ${videoData.status?.privacyStatus || privacyStatus}`);
  return { ...videoData, watchUrl };
}

async function appendSummary(lines) {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;
  await fsPromises.appendFile(summaryFile, `${lines.join("\n")}\n`, "utf8");
}

const DEFAULT_TITLE =
  "Mobilitas Jakarta & Realita Transportasi Publik: Studi Kasus Mahasiswa Telkom University Jakarta";

const DEFAULT_DESCRIPTION = `Benarkah pengguna kendaraan pribadi tidak peduli macet dan polusi Jakarta?
Faktanya justru sebaliknya: dari survei kami terhadap 56 mahasiswa aktif Telkom University Jakarta, 70,8% pengguna kendaraan pribadi peduli polusi udara dan siap beralih ke transportasi umum — selama fasilitasnya memadai!

Di kota dengan ~10,68 juta penduduk, pangsa pengguna transportasi publik Jakarta baru sekitar 10% dari target ideal 55% (ITDP Indonesia, 2024).

Tim Penyusun — Kelompok 6 Telkom University Jakarta:
• Fadhil Rabbani (110032600006)
• Mutia Adila Alhusna (110032630003)
• Salwaa Shafiyyah (110032600005)

Sumber Data: ITDP Indonesia (2024) & Data Primer Survei 56 Mahasiswa Aktif Telkom University Jakarta

@dcs_telu @telkomuniversity #SDGS12 #SDGs12 #kampusberdampak #Pancasila #TransportasiUmum #MobilitasJakarta #TelkomUniversityJakarta`;

const DEFAULT_TAGS =
  "pancasila,telkom university jakarta,transportasi umum jakarta,mobilitas jakarta,sdgs12,kampusberdampak,kelompok 6";

async function main() {
  const rawKoraInput = requireEnv("KORA_FILE_ID");
  const koraFileId = extractKoraFileId(rawKoraInput);
  const credentials = resolveCredentials();

  const title = process.env.YT_TITLE?.trim() || DEFAULT_TITLE;
  const description = process.env.YT_DESCRIPTION?.trim() || DEFAULT_DESCRIPTION;
  const tags = (process.env.YT_TAGS?.trim() || DEFAULT_TAGS)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const privacyStatus = process.env.YT_PRIVACY_STATUS?.trim() || "unlisted";
  const categoryId = process.env.YT_CATEGORY_ID?.trim() || "27";

  const tempFile = path.resolve("renders", `kora-${koraFileId}.mp4`);
  const fileSize = await downloadFromKora(koraFileId, tempFile);

  const accessToken = await getAccessToken(credentials);
  const result = await uploadToYouTube({
    filePath: tempFile,
    fileSize,
    accessToken,
    title,
    description,
    tags,
    privacyStatus,
    categoryId,
  });

  await appendSummary([
    "## YouTube Upload Complete",
    `- **Video URL:** ${result.watchUrl}`,
    `- **Video ID:** \`${result.id}\``,
    `- **Title:** ${result.snippet?.title || title}`,
    `- **Privacy:** \`${result.status?.privacyStatus || privacyStatus}\``,
    `- **Source Kora File ID:** \`${koraFileId}\``,
  ]);

  if (privacyStatus !== "private" && result.status?.privacyStatus === "private") {
    console.log(
      "[YouTube] Note: Video was locked to 'private' by YouTube (normal for unverified API projects). You can switch it to Unlisted/Public in YouTube Studio."
    );
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
