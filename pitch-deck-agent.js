import axios from 'axios';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import readline from 'readline';

dotenv.config();

class PitchDeckAgent {
    constructor(apiKey = null) {
        this.apiKey = apiKey || process.env.TWOSLIDES_API_KEY;
        if (!this.apiKey) {
            throw new Error("API Key is required. Set TWOSLIDES_API_KEY in .env or pass it to the constructor.");
        }
        this.baseUrl = "https://2slides.com/api/v1";
        this.client = axios.create({
            baseURL: this.baseUrl,
            headers: {
                'Authorization': `Bearer ${this.apiKey}`,
                'Content-Type': 'application/json'
            }
        });
    }

    async makeRequest(method, endpoint, data = null, params = null) {
        try {
            const response = await this.client({
                method,
                url: endpoint,
                data,
                params
            });
            return response.data;
        } catch (error) {
            console.error(`\n[-] Request failed: ${error.response?.status} ${error.response?.statusText}`);
            if (error.response?.data) {
                console.error(`[-] Response body:`, JSON.stringify(error.response.data, null, 2));
            }
            throw error;
        }
    }

    async searchThemes(query = "pitch deck") {
        return await this.makeRequest('GET', '/themes/search', null, { query: query });
    }

    async generateSlides(userInput, themeId, responseLanguage = "Auto", mode = "sync") {
        const payload = { userInput, themeId, responseLanguage, mode };
        return await this.makeRequest('POST', '/slides/generate', payload);
    }

    async generatePdfSlides(userInput, responseLanguage = "Auto") {
        const payload = { userInput, responseLanguage };
        return await this.makeRequest('POST', '/slides/create-pdf-slides', payload);
    }

    async checkJobStatus(jobId) {
        return await this.makeRequest('GET', `/jobs/${jobId}`);
    }

    async waitForCompletion(jobId, interval = 5000, timeout = 300000) {
        const startTime = Date.now();
        while (Date.now() - startTime < timeout) {
            const statusData = await this.checkJobStatus(jobId);
            const status = statusData.data?.status || statusData.status;

            if (status === "completed" || status === "success") {
                console.log("\n[+] Slides generation completed!");
                return statusData.data?.downloadUrl || statusData.downloadUrl;
            } else if (status === "failed") {
                console.log(`\n[-] Job failed: ${statusData.data?.message || statusData.message}`);
                return null;
            }

            process.stdout.write(`[*] Current status: ${status}... waiting ${interval / 1000}s\r`);
            await new Promise(resolve => setTimeout(resolve, interval));
        }
        console.log("\n[-] Timeout reached.");
        return null;
    }

    async downloadFile(url, outputPath) {
        console.log(`[*] Downloading file to ${outputPath}...`);
        const response = await axios({
            url,
            method: 'GET',
            responseType: 'stream'
        });

        const writer = fs.createWriteStream(outputPath);
        response.data.pipe(writer);

        return new Promise((resolve, reject) => {
            writer.on('finish', () => {
                console.log(`[+] Downloaded: ${outputPath}`);
                resolve();
            });
            writer.on('error', reject);
        });
    }
}

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const question = (query) => new Promise((resolve) => rl.question(query, resolve));

async function main() {
    try {
        const agent = new PitchDeckAgent();
        console.log("\n--- AI Presentation Agent (Node.js) ---");
        console.log("1. Standard PPTX (Fast PPT)");
        console.log("2. Creative PDF (Nano Banana)");
        
        const choice = await question("\nChoose output format (1/2, default: 1): ");
        let pitchContent = await question("\nEnter your presentation content (or press enter for default): ");

        if (!pitchContent.trim()) {
            pitchContent = `
            Create a professional pitch deck for a new AI startup called 'Trae AI'.
            1. Title Slide: Trae AI - The future of pair programming.
            2. The Problem: Coding is slow and error-prone.
            3. The Solution: An AI agent that works with you in real-time.
            4. Market Size: $100B software development market.
            5. Team: Experienced AI researchers and developers.
            6. Roadmap: Beta launch in Q2, Global scale in Q4.
            `;
            console.log(`Using default content:\n${pitchContent}`);
        }

        if (choice === "2") {
            console.log("\n[*] Starting creative PDF generation...");
            const result = await agent.generatePdfSlides(pitchContent);
            if (result.success) {
                const jobId = result.jobId || result.data?.jobId;
                console.log(`[*] Job ID: ${jobId}`);
                const downloadUrl = await agent.waitForCompletion(jobId);
                if (downloadUrl) {
                    const outputFilename = `presentation_${Date.now()}.pdf`;
                    await agent.downloadFile(downloadUrl, outputFilename);
                }
            } else {
                console.log(`[-] Error: ${result.message}`);
            }
        } else {
            console.log("\n[*] Searching for suitable pitch deck themes...");
            const themesData = await agent.searchThemes("pitch deck");
            let themeId = "pitch-deck-standard-uuid";

            if (themesData.success && themesData.data?.length > 0) {
                const theme = themesData.data[0];
                console.log(`Found ${themesData.data.length} themes. Selecting: '${theme.name}'`);
                themeId = theme.id;
            } else {
                console.log(`[*] No themes found, using fallback: ${themeId}`);
            }

            console.log("[*] Starting slide generation...");
            const result = await agent.generateSlides(pitchContent, themeId, "Auto", "sync");
            
            if (result.success) {
                const data = result.data || result;
                const downloadUrl = data.downloadUrl;
                const jobId = data.jobId;

                if (downloadUrl) {
                    console.log("\n[+] Slides generated successfully (Sync)!");
                    const outputFilename = `pitch_deck_${Date.now()}.pptx`;
                    await agent.downloadFile(downloadUrl, outputFilename);
                } else if (jobId) {
                    console.log(`[*] Generation in progress (Async), Job ID: ${jobId}`);
                    const finalUrl = await agent.waitForCompletion(jobId);
                    if (finalUrl) {
                        const outputFilename = `pitch_deck_${Date.now()}.pptx`;
                        await agent.downloadFile(finalUrl, outputFilename);
                    }
                }
            } else {
                console.log(`[-] Error: ${result.message}`);
            }
        }
    } catch (error) {
        console.error(`[-] An error occurred: ${error.message}`);
    } finally {
        rl.close();
    }
}

main();
