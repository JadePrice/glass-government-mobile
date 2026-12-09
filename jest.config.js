module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/__tests__"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^react-native$": "<rootDir>/__tests__/helpers/reactNativeMock.ts",
    "\\.(png|jpg|jpeg|webp|svg|ttf|otf)$": "<rootDir>/__tests__/helpers/assetMock.ts"
  },
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: { jsx: "react-jsx", module: "CommonJS" } }]
  },
  testMatch: ["**/__tests__/**/*.test.ts", "**/__tests__/**/*.test.tsx"]
};
