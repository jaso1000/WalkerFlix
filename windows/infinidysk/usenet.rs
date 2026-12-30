//! Serves one file as a Usenet post on this computer: `usenet <file> <out.nzb>`; prints the port.
use std::fmt::Write as _;

#[tokio::main(flavor = "current_thread")]
async fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let data = std::fs::read(&args[1])?;
    let name = std::path::Path::new(&args[1]).file_name().unwrap().to_string_lossy().into_owned();
    let posts = infinidysk_testkit::post("film", &name, &data, 716_800);
    let mut nzb = format!(
        "<?xml version=\"1.0\"?><nzb xmlns=\"http://www.newzbin.com/DTD/2003/nzb\"><file poster=\"p\" date=\"1790000000\" subject=\"&quot;{name}&quot; yEnc (1/{})\"><groups><group>a.b.test</group></groups><segments>",
        posts.len()
    );
    for (i, p) in posts.iter().enumerate() {
        write!(nzb, "<segment bytes=\"{}\" number=\"{}\">{}</segment>", p.wire.len(), i + 1, p.message_id).unwrap();
    }
    nzb.push_str("</segments></file></nzb>");
    std::fs::write(&args[2], nzb)?;
    let server = infinidysk_testkit::LoopbackServer::start(posts).await?;
    println!("{}", server.addr().port());
    std::future::pending::<()>().await;
    Ok(())
}
