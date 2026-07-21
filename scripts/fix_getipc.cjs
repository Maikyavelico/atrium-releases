const fs = require('fs');
const path = require('path');

// Files that have local getIpc definitions that need to be replaced
const pagesDir = 'src/pages';
const componentsDir = 'src/components';

const files = [
  ...fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx')).map(f => path.join(pagesDir, f)),
];

// Pattern: local getIpc definition (multiline)
const localGetIpcPatterns = [
  // Pattern 1: const getIpc = () => { if (typeof window ... require ... }
  /const getIpc = \(\) => \{\s*\n\s*if \(typeof window[^}]+\}\s*\n\s*return null;\s*\n\};?\s*\n/g,
  // Pattern 2: single line version
  /const getIpc = \(\) => \{ return \(window as any\)\.require \? \(window as any\)\.require\('electron'\)\.ipcRenderer : null; \};?\s*\n/g,
];

let totalFixed = 0;

files.forEach(filePath => {
  let content = fs.readFileSync(filePath, 'utf8');
  const originalContent = content;
  let hadLocalGetIpc = false;
  
  // Check if file has a local getIpc definition
  for (const pattern of localGetIpcPatterns) {
    if (pattern.test(content)) {
      hadLocalGetIpc = true;
      // Reset lastIndex since we used .test()
      pattern.lastIndex = 0;
      // Remove the local definition
      content = content.replace(pattern, '');
      break;
    }
  }
  
  if (!hadLocalGetIpc) {
    // Try a more generic approach - look for getIpc that uses require('electron')
    const genericPattern = /const getIpc = \(\)[^{]*\{[^}]*require\('electron'\)[^}]*\};?\s*\n/g;
    if (genericPattern.test(content)) {
      hadLocalGetIpc = true;
      genericPattern.lastIndex = 0;
      content = content.replace(genericPattern, '');
    }
  }
  
  if (hadLocalGetIpc) {
    // Check if it already imports getIpc from utils/ipc
    if (!content.includes("from '../utils/ipc'") && !content.includes("from './utils/ipc'")) {
      // Add import at top (after last import line)
      const lines = content.split('\n');
      let lastImportIdx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('import ')) lastImportIdx = i;
      }
      if (lastImportIdx >= 0) {
        lines.splice(lastImportIdx + 1, 0, "import { getIpc } from '../utils/ipc';");
        content = lines.join('\n');
      }
    }
    
    fs.writeFileSync(filePath, content);
    console.log(`FIXED: ${filePath}`);
    totalFixed++;
  } else {
    // Check if it uses getIpc but doesn't define it and doesn't import it
    if (content.includes('getIpc') && !content.includes("from '../utils/ipc'") && !content.includes("from './utils/ipc'")) {
      console.log(`WARN: ${filePath} uses getIpc but doesn't define or import it`);
    }
  }
});

console.log(`\nTotal files fixed: ${totalFixed}`);
