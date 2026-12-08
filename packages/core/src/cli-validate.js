import fs from 'node:fs';
import { validateArticle } from './content-validator.js';

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node packages/core/src/cli-validate.js <article.json> [website.config.json]');
  process.exit(1);
}

const article = JSON.parse(fs.readFileSync(filePath, 'utf8'));
const websiteConfig = process.argv[3]
  ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8'))
  : null;

const result = validateArticle(article, { websiteConfig });
console.log(JSON.stringify(result, null, 2));
if (!result.canPublish) {
  process.exit(2);
}
