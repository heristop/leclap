import { compileOnDevice } from './compileOnDevice';
import { CoreCompilationService } from './CoreCompilationService';

declare const jest: {
  mock(moduleName: string, factory: () => unknown): void;
  fn(impl?: (...args: never[]) => unknown): unknown;
};
type Mock = { mock: { calls: unknown[][] } };

jest.mock('./CoreCompilationService', () => ({
  CoreCompilationService: jest.fn(() => ({ compile: jest.fn(async () => ({ success: true })) })),
}));
jest.mock('./ffmpegAvailability', () => ({ isFFmpegAvailable: () => true }));

describe('compileOnDevice', () => {
  // The builder and every export go through here: the 4K bench lifts the device resolution limits through a
  // constructor option, so this entry must never pass one.
  it('builds the compile service without the resolution bench option', async () => {
    await compileOnDevice({ global: { resolution: '4k' }, sections: [] }, {});

    expect((CoreCompilationService as unknown as Mock).mock.calls).toEqual([[]]);
  });
});
