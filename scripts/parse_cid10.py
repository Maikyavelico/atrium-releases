import fitz
import json
import re

def parse_cid10_pdf(pdf_path, output_json):
    doc = fitz.open(pdf_path)
    cid_dict = {}
    
    # CID-10 format is typically: Letter + 2 digits + optional dot + 1 digit (e.g. F19.2 or F19)
    # Followed by the description.
    # We will look for lines starting with this pattern.
    pattern = re.compile(r'^([A-Z]\d{2}(?:\.\d)?)\s+(.*)')
    
    for page in doc:
        text = page.get_text()
        lines = text.split('\n')
        current_code = None
        current_desc = []
        
        for line in lines:
            line = line.strip()
            if not line:
                continue
            
            match = pattern.match(line)
            if match:
                # If we had a previous code, save it
                if current_code:
                    cid_dict[current_code] = ' '.join(current_desc).strip()
                
                current_code = match.group(1).upper()
                current_desc = [match.group(2)]
            elif current_code:
                # Continuation of description
                # If it's a completely new section or unrelated text, we might need to filter it
                # but usually CID pdfs are just lists
                # Stop continuation if it looks like a page number or random header
                if len(line) < 4 and line.isdigit():
                    continue
                current_desc.append(line)
                
        # Save last code on page
        if current_code:
            cid_dict[current_code] = ' '.join(current_desc).strip()
            
    with open(output_json, 'w', encoding='utf-8') as f:
        json.dump(cid_dict, f, ensure_ascii=False, indent=2)
        
    print(f"Extracted {len(cid_dict)} CID-10 codes.")

if __name__ == '__main__':
    parse_cid10_pdf('cid-10.pdf', 'public/cid-10.json')
