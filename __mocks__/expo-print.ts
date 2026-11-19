export const printToFileAsync = jest.fn(async (options: { html: string }) => {
  return {
    uri: 'file:///data/user/0/host.exp.exponent/cache/Print/mock-statement.pdf',
    numberOfPages: 1,
  };
});

export const printAsync = jest.fn(async () => {});
