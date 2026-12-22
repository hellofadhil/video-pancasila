import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";

const API_BASE = process.env.KORA_API_BASE || "https://api-drive.baselab.web.id";

async function uploadToKora(filePath, rawTargetDir = "Pancasila") {
  const apiKey = process.env.KORA_API_KEY;
  if (!apiKey) {
    throw new Error("Missing KORA_API_KEY environment variable (set it in GitHub repository secrets).");
  }

  const targetDir = rawTargetDir.replace(/^\/+|\/+$/g, "") || "Pancasila";
  const fileName = path.basename(filePath);
  const stats = await fsPromises.stat(filePath);
  if (!stats.isFile() || stats.size === 0) {
    throw new Error(`File not found or empty: ${filePath}`);
  }

  const authHeader = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };

  console.log(`[Kora] 1/3 Initiating upload: ${fileName} -> /${targetDir} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
  const initRes = await fetch(`${API_BASE}/files/upload/initiate`, {
    method: "POST",
    headers: authHeader,
    body: JSON.stringify({
      name: fileName,
      path: targetDir,
      mimeType: "video/mp4",
    }),
  });
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new Error(`Initiate failed (${initRes.status} ${initRes.statusText}): ${errText}`);
  }
  const initData = await initRes.json();
  const uploadUrl = initData.uploadUrl;
  if (!uploadUrl) {
    throw new Error(`Initiate response missing uploadUrl: ${JSON.stringify(initData)}`);
  }

  console.log("[Kora] 2/3 Uploading binary payload...");
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Length": stats.size.toString(),
    },
    body: fs.createReadStream(filePath),
    duplex: "half",
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(`Upload binary failed (${putRes.status} ${putRes.statusText}): ${errText}`);
  }
  const driveData = await putRes.json();
  if (!driveData?.id) {
    throw new Error(`Upload response missing file id: ${JSON.stringify(driveData)}`);
  }

  console.log(`[Kora] 3/3 Completing metadata registration (driveId=${driveData.id})...`);
  const completeRes = await fetch(`${API_BASE}/files/upload/complete`, {
    method: "POST",
    headers: authHeader,
    body: JSON.stringify({
      driveId: driveData.id,
      name: fileName,
      path: targetDir,
      type: "file",
      sizeBytes: stats.size,
    }),
  });
  if (!completeRes.ok) {
    const errText = await completeRes.text().catch(() => "");
    throw new Error(`Completion failed (${completeRes.status} ${completeRes.statusText}): ${errText}`);
  }

  const result = await completeRes.json();
  console.log("[Kora] Upload complete!");
  console.log(JSON.stringify(result, null, 2));
  return result;
}

const [, , fileArg, targetArg] = process.argv;
if (!fileArg) {
  console.error("Usage: node scripts/upload-kora.mjs <filePath> [targetDir]");
  process.exit(1);
}

uploadToKora(fileArg, targetArg || "Pancasila").catch((err) => {
  console.error(`[Kora] ERROR: ${err.message}`);
  process.exit(1);
});
