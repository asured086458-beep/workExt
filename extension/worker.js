import { recordSubmission } from "./choices.js";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "workflow-submit") return;
  recordSubmission(message, sender).then(saved => respond(!!saved), () => respond(false));
  return true;
});

const imageData = {};
for (const size of [16, 32, 48]) {
  const context = new OffscreenCanvas(size, size).getContext("2d");
  context.scale(size / 32, size / 32);
  context.fillStyle = "#115d55";
  context.beginPath();
  context.roundRect(0, 0, 32, 32, 8);
  context.fill();
  context.strokeStyle = "#b8f6d2";
  context.lineWidth = 3.5;
  context.lineCap = context.lineJoin = "round";
  context.beginPath();
  context.moveTo(7, 16);
  context.lineTo(13, 22);
  context.lineTo(24, 10);
  context.stroke();
  imageData[size] = context.getImageData(0, 0, size, size);
}
chrome.action.setIcon({ imageData });
