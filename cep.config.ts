export interface CepHostSpec {
  name: string;
  version: string;
}

export interface CepExtensionConfig {
  id: string;
  displayName: string;
  version: string;
  hosts: CepHostSpec[];
  wsPort: number;
  mainHtml: string;
  scriptPath: string;
}

export const cepConfig: CepExtensionConfig = {
  id: 'com.ae.productivity.suite',
  displayName: 'AE Productivity Suite',
  version: '1.0.0',
  hosts: [
    {
      name: 'AEFT',
      version: '[24.0,99.9]'
    }
  ],
  wsPort: 8765,
  mainHtml: './index.html',
  scriptPath: './jsx/index.jsx'
};

export default cepConfig;
