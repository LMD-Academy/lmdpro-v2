const fs = require('fs');
const glob = require('glob');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const files = glob.sync('src/**/*.tsx').concat(glob.sync('src/**/*.ts'));
let errors = 0;

for (const file of files) {
  const code = fs.readFileSync(file, 'utf-8');
  let ast;
  try {
    ast = parser.parse(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx']
    });
  } catch(e) {
    continue;
  }

  traverse(ast, {
    Function(path) {
      // Very simple: inside this function, find if a hook is called inside a block that is conditionally executed
      // or if it's called after a return statement.
      let hasReturn = false;
      let hookAfterReturn = false;
      let hookInCondition = false;
      
      const componentName = path.node.id ? path.node.id.name : 'anonymous';
      
      // We only care about components (starts with uppercase) or hooks (starts with use)
      const isComponent = /^[A-Z]/.test(componentName) || /^use[A-Z]/.test(componentName) || 
                          (path.parent.type === 'VariableDeclarator' && /^[A-Z]/.test(path.parent.id.name));
                          
      if (!isComponent) return;

      path.traverse({
        ReturnStatement(retPath) {
          if (retPath.getFunctionParent() === path) {
            hasReturn = true;
          }
        },
        CallExpression(callPath) {
          if (callPath.getFunctionParent() === path) {
             const callee = callPath.node.callee;
             if (callee.type === 'Identifier' && /^use[A-Z]/.test(callee.name)) {
                // Check if we are after a return
                // Check if we are inside a condition
                
                let current = callPath;
                while (current && current !== path) {
                   if (current.type === 'IfStatement' || current.type === 'ForStatement' || current.type === 'WhileStatement' || current.type === 'SwitchStatement' || current.type === 'ConditionalExpression' || current.type === 'LogicalExpression') {
                      console.log(`Hook ${callee.name} called conditionally in ${file}:${callPath.node.loc.start.line}`);
                      hookInCondition = true;
                   }
                   current = current.parentPath;
                }
             }
          }
        }
      });
      
      // Checking hook after return requires checking lexical order
      path.traverse({
        BlockStatement(blockPath) {
           let seenReturn = false;
           for (const stmt of blockPath.node.body) {
              if (stmt.type === 'ReturnStatement' || (stmt.type === 'IfStatement' && stmt.consequent.type === 'ReturnStatement')) {
                 seenReturn = true;
              } else if (seenReturn) {
                 // Check if this statement contains a hook
                 traverse(stmt, {
                    noScope: true,
                    CallExpression(callPath) {
                       const callee = callPath.node.callee;
                       if (callee.type === 'Identifier' && /^use[A-Z]/.test(callee.name)) {
                          console.log(`Hook ${callee.name} called after return in ${file}:${callPath.node.loc.start.line}`);
                          errors++;
                       }
                    }
                 });
              }
           }
        }
      });
    }
  });
}
if (errors === 0) console.log("No hooks after return found.");
