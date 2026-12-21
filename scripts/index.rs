// Build independent, cacheable street indexes without a package manager.
use std::{fs, io};

const SHARDS: usize = 251; // Prime to spread even and round house numbers evenly.

fn record(line: &str) -> Option<(usize, String)> {
    let fields: Vec<_> = line.split('\t').collect();
    let [address, city, postal, zip, lat, lon] = fields[..] else {
        return None;
    };
    let number: usize = address
        .split(|c: char| !c.is_ascii_digit())
        .next()?
        .parse()
        .ok()?;
    let lat: f64 = lat.parse().ok()?;
    let lon: f64 = lon.parse().ok()?;
    if !(47.44..47.79).contains(&lat) || !(-122.45..-122.20).contains(&lon) {
        return None;
    }
    let city = if city.is_empty() { postal } else { city };
    let alias = if city.eq_ignore_ascii_case(postal) {
        ""
    } else {
        postal
    };
    // Omit shared degree prefixes. Six decimal places retain sub-meter precision.
    let north = ((lat - 47.0) * 1e6).round() as i32;
    let west = ((-lon - 122.0) * 1e6).round() as i32;
    Some((
        number % SHARDS,
        format!("{address}\t{city}\t{alias}\t{zip}\t{north}\t{west}\n"),
    ))
}

fn main() -> io::Result<()> {
    let input = fs::read_to_string(".cache/points.tsv")?;
    let mut shards = vec![Vec::new(); SHARDS];
    let mut count = 0;
    for (key, row) in input.lines().filter_map(record) {
        // The Allen School publishes 185 for King County’s 3785 (Paul G. Allen Center).
        // https://www.cs.washington.edu/who-we-are/contact-us/
        if let Some(details) = row.strip_prefix("3785 EAST STEVENS WAY NE\tSeattle\t") {
            shards[185 % SHARDS].push(format!("185 E STEVENS WAY NE\tSeattle\t{details}"));
        }
        shards[key].push(row);
        count += 1;
    }
    assert!(count > 200_000 && count * 100 >= input.lines().count() * 99);
    fs::create_dir_all("docs/addresses")?;
    for (key, mut rows) in shards.into_iter().enumerate() {
        rows.sort_unstable();
        rows.dedup();
        fs::write(format!("docs/addresses/{key}.txt"), rows.concat())?;
    }
    println!("Indexed {count} points in {SHARDS} shards");
    Ok(())
}

#[test]
fn groups_by_house_number_and_preserves_postal_aliases() {
    assert_eq!(
        record("400 BROAD ST\tSeattle\tSEATTLE\t98109\t47.62049279\t-122.34930125"),
        Some((
            149,
            "400 BROAD ST\tSeattle\t\t98109\t620493\t349301\n".into()
        ))
    );
    assert_eq!(
        record("400 SW 152ND ST\tBurien\tSEATTLE\t98166\t47.46714728\t-122.33961213"),
        Some((
            149,
            "400 SW 152ND ST\tBurien\tSEATTLE\t98166\t467147\t339612\n".into()
        ))
    );
}

#[test]
fn skips_incomplete_points() {
    assert!(record("1 MAIN ST\tSeattle\t\t98109\t\t-122").is_none());
    assert!(record("Incomplete").is_none());
}
