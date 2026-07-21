const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf8');

// 1. Add import
if (!code.includes('FloatingChat')) {
  code = code.replace("import { MatriciamentoArchive } from './components/MatriciamentoArchive';", 
    "import { MatriciamentoArchive } from './components/MatriciamentoArchive';\nimport { FloatingChat } from './components/FloatingChat';");
}

// 2. Add FloatingChat component inside AppRoutes
const containerEnd = `        </div>
      </div>
    </div>
  )
}`;

const newContainerEnd = `        </div>
      </div>
      <FloatingChat user={user} getIpc={getIpc} />
    </div>
  )
}`;

if (code.includes(containerEnd) && !code.includes('<FloatingChat')) {
  code = code.replace(containerEnd, newContainerEnd);
  fs.writeFileSync('src/App.tsx', code);
  console.log('App.tsx patched to include FloatingChat');
} else {
  console.log('App.tsx already contains FloatingChat or structure changed.');
}
