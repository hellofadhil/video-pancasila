import http from "node:http";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const PORT = 43210;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/oauth2callback`;
const SCOPE = "https://www.googleapis.com/auth/youtube.upload";

async function main() {
  const rl = readline.createInterface({ input, output });
  const clientId = (process.env.YOUTUBE_CLIENT_ID || (await rl.question("YOUTUBE_CLIENT_ID: "))).trim();
  const clientSecret = (
    process.env.YOUTUBE_CLIENT_SECRET || (await rl.question("YOUTUBE_CLIENT_SECRET: "))
  ).trim();
  rl.close();

  if (!clientId || !clientSecret) {
    throw new Error("Both YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are required.");
  }

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", SCOPE);
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");

  console.log("\n1. Buka URL ini di browser dan login ke channel YouTube tujuan:\n");
  console.log(authUrl.toString());
  console.log(`\n2. Menunggu callback di ${REDIRECT_URI} ...\n`);
  console.log("   (Pastikan OAuth Client di Google Cloud Console bertipe 'Desktop app',");
  console.log(`    atau jika 'Web application', tambahkan redirect URI: ${REDIRECT_URI})\n`);

  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
      if (reqUrl.pathname !== "/oauth2callback") {
        res.writeHead(404).end("Not found");
        return;
      }

      const error = reqUrl.searchParams.get("error");
      const authCode = reqUrl.searchParams.get("code");
      if (error || !authCode) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Gagal otorisasi: ${error || "missing code"}`);
        server.close();
        reject(new Error(`OAuth failed: ${error || "missing code"}`));
        return;
      }

      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Berhasil! Kamu boleh tutup tab browser ini dan kembali ke terminal.");
      server.close();
      resolve(authCode);
    });

    server.on("error", reject);
    server.listen(PORT, "127.0.0.1");
  });

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }).toString(),
  });

  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.refresh_token) {
    throw new Error(`Failed to exchange code for refresh_token: ${JSON.stringify(tokenData)}`);
  }

  console.log("Berhasil mendapatkan YOUTUBE_REFRESH_TOKEN!\n");
  console.log("Simpan ke GitHub Actions Secrets dengan perintah berikut (atau lewat Settings -> Secrets -> Actions):");
  console.log(`  gh secret set YOUTUBE_CLIENT_ID --repo hellofadhil/video-pancasila`);
  console.log(`  gh secret set YOUTUBE_CLIENT_SECRET --repo hellofadhil/video-pancasila`);
  console.log(`  gh secret set YOUTUBE_REFRESH_TOKEN --repo hellofadhil/video-pancasila`);
  console.log("\nNilai YOUTUBE_REFRESH_TOKEN:");
  console.log(tokenData.refresh_token);
}

main().catch((err) => {
  console.error(`\n[ERROR] ${err.message}`);
  process.exit(1);
});
