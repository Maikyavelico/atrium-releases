import pdfplumber
import json
import re

def parse_cid10_pdf(pdf_path, output_json):
    cid_dict = {}
    pattern = re.compile(r'^([A-Z]\d{2}(?:\.\d)?)\s+(.*)')
    
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            text = page.extract_text()
            if not text:
                continue
                
            lines = text.split('\n')
            current_code = None
            current_desc = []
            
            for line in lines:
                line = line.strip()
                if not line:
                    continue
                
                match = pattern.match(line)
                if match:
                    if current_code:
                        cid_dict[current_code] = ' '.join(current_desc).strip()
                    
                    current_code = match.group(1).upper()
                    current_desc = [match.group(2)]
                elif current_code:
                    if len(line) < 4 and line.isdigit():
                        continue
                    current_desc.append(line)
                    
            if current_code:
                cid_dict[current_code] = ' '.join(current_desc).strip()
                
    with open(output_json, 'w', encoding='utf-8') as f:
        json.dump(cid_dict, f, ensure_ascii=False, indent=2)
        
    print(f"Extracted {len(cid_dict)} CID-10 codes using pdfplumber.")

if __name__ == '__main__':
    parse_cid10_pdf('cid-10.pdf', 'public/cid-10.json')
