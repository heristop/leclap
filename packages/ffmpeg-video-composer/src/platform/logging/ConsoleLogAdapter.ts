import AbstractLogger from './AbstractLogger';

function consoleMethod(level: 'debug' | 'log' | 'info' | 'warn' | 'error') {
  return (message: string): void => {
    console[level](`[FFmpeg Video Composer] ${message}`);
  };
}

export default class ConsoleLogAdapter extends AbstractLogger {
  debug = consoleMethod('debug');
  log = consoleMethod('log');
  info = consoleMethod('info');
  warn = consoleMethod('warn');
  error = consoleMethod('error');
}
