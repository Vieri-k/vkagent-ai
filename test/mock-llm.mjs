/**
 * Server chat/completions palsu (SSE) untuk uji TUI & alur agent tanpa jaringan.
 * Jalankan: node test/mock-llm.mjs [port]  → cetak "ready <port>"
 */
import http from "node:http";

export function startMockLlm(port = 0) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let payload = {};
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        payload = {};
      }
      const hasTool = (payload.messages || []).some((m) => m.role === "tool");
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const send = (obj) => res.write("data: " + JSON.stringify(obj) + "\n\n");
      if (!hasTool) {
        for (const t of ["Melihat isi direktori dulu.", " Pakai tool bash."]) send({ choices: [{ delta: { reasoning_content: t } }] });
        send({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call_1",
                    type: "function",
                    function: { name: "bash", arguments: JSON.stringify({ command: "ls -la /tmp/vk-test-work" }) },
                  },
                ],
              },
            },
          ],
        });
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      for (const t of ["Selesai. ", "Isi direktori sudah dicek."]) send({ choices: [{ delta: { content: t } }] });
      send({ choices: [{ delta: {} }], usage: { prompt_tokens: 12, completion_tokens: 7, total_tokens: 19 } });
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

if (process.argv[1] && process.argv[1].endsWith("mock-llm.mjs")) {
  const port = Number(process.argv[2]) || 45871;
  startMockLlm(port).then(({ port: p }) => console.log("ready " + p));
}
