import {defineConfig,devices} from "@playwright/test";
const executablePath=process.env.PLAYWRIGHT_CHROME_PATH||(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":undefined);
export default defineConfig({testDir:"./e2e",timeout:30_000,use:{baseURL:process.env.E2E_BASE_URL||"http://localhost:3000",trace:"retain-on-failure",launchOptions:{executablePath}},projects:[{name:"chromium",use:{...devices["Desktop Chrome"]}},{name:"mobile",use:{...devices["Pixel 7"]}}]});
