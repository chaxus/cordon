/** 测试专用：three-oracle 是 devDependency 里的真 three@0.180.0，只在 *.parity.test.ts 里作标准答案。 */
declare module 'three-oracle' {
  const three: any;
  export = three;
}
