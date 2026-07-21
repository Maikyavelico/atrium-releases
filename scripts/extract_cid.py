import json
import re
from pypdf import PdfReader

def build_json():
    reader = PdfReader("cid-11.pdf")
    text = ""
    for page in reader.pages:
        text += page.extract_text() + "\n"
        
    # Example format in CID-11 is usually:
    # 6A00 Schizophrenia
    # Let's find patterns that look like CID-11 codes. 
    # Usually they are 4-5 alphanumeric characters starting with a number or letter, e.g., 6A00, 6A00.0
    
    # We will use a regex to capture lines that start with a code.
    # The pdf extraction might have broken lines, but let's try a simple heuristic.
    
    lines = text.split('\n')
    cid_dict = {}
    
    # CID-11 codes are typically like: 1A00, 6A00, 6A00.0, etc.
    # We will look for something like: ^([1-9A-Z]{2}\d{2}(\.\d+)?) (.+)
    pattern = re.compile(r'^([1-9A-Z]{4}(?:\.\d+)?)\s+(.+)$')
    
    for line in lines:
        line = line.strip()
        if not line:
            continue
        
        match = pattern.match(line)
        if match:
            code = match.group(1)
            desc = match.group(2)
            # Only add if it looks like a valid CID-11 code format (e.g. 6A00, not 2018)
            if re.match(r'^[1-9A-Z]{2}\d{1,2}', code):
                cid_dict[code] = desc
                
    with open('public/cid-11.json', 'w', encoding='utf-8') as f:
        json.dump(cid_dict, f, ensure_ascii=False, indent=2)
        
    print(f"Extracted {len(cid_dict)} CID codes.")
    
if __name__ == "__main__":
    build_json()
