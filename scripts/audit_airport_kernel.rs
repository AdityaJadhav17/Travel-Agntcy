//! Benchmark only. No application code links to this library.
use std::slice;

/// # Safety
/// Inputs must each contain n initialized doubles. Output must be writable for n
/// doubles and disjoint from both inputs. All pointers must be aligned and non-null.
#[no_mangle]
pub unsafe extern "C" fn distances(
    lat: f64,
    lon: f64,
    lats: *const f64,
    lons: *const f64,
    out: *mut f64,
    n: usize,
) {
    let (a, b, d) = unsafe {
        (
            slice::from_raw_parts(lats, n),
            slice::from_raw_parts(lons, n),
            slice::from_raw_parts_mut(out, n),
        )
    };
    let cos = lat.to_radians().cos();
    for i in 0..n {
        let h = ((a[i] - lat).to_radians() / 2.0).sin().powi(2)
            + cos * a[i].to_radians().cos() * ((b[i] - lon).to_radians() / 2.0).sin().powi(2);
        d[i] = 3958.8 * 2.0 * h.sqrt().min(1.0).asin();
    }
}
