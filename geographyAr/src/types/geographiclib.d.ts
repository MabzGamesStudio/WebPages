declare module 'geographiclib-geodesic' {
  interface GeodesicResult {
    lat2?: number;
    lon2?: number;
    s12?: number;
    azi1?: number;
  }
  const lib: {
    Geodesic: {
      WGS84: {
        Inverse(lat1: number, lon1: number, lat2: number, lon2: number): GeodesicResult;
        Direct(lat1: number, lon1: number, azi1: number, s12: number): GeodesicResult;
      };
    };
  };
  export default lib;
}
