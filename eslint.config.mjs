import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Regles del React Compiler que no encaixen amb el patró de l'app: les refs del DM viatgen
  // juntes dins de la bossa `R = useDMRefs()` i el compilador no sap que `R.x` és una ref, així
  // que cada `R.x.current = …` sortia com a error (més de 300 falsos positius). El React
  // Compiler no està activat (`next.config.ts`), així que no es perd cap optimització.
  {
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/refs": "off",
      "react-hooks/preserve-manual-memoization": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
