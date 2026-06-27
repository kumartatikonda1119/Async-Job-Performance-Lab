function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomWorkMs() {
  return 2000 + Math.floor(Math.random() * 8001);
}

async function simulateReportWork() {
  const duration = randomWorkMs();
  await sleep(duration);
  return duration;
}

module.exports = { sleep, simulateReportWork };
